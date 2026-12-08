import { SimError } from "../errors"
import { type Graph, sha256, type TrackResult } from "../graph/build"
import type { Blueprint } from "../import/litematic"
import { type PresentationCue, type PresentationFile, resolveAnchor } from "../import/presentation"
import type { Sidecar } from "../import/sidecar"
import {
  type Branch,
  buildSteps,
  buildTrace,
  buildTraceView,
  canonicalBytes,
  type Change,
  type Core,
  type Events,
  type InteractionManifest,
  type ManifestNode,
  type PresentationAddition,
  type Ref,
  type Sha,
  type SnapshotRef,
  type Step,
  type Track,
  type TraceViewFrame,
} from "../wire"
import { indexTraceBlocks } from "./block-index"

export const GRAPH_BYTE_LIMIT = 32 * 1024 * 1024

export type ObjectKind =
  | "manifest"
  | "blueprint"
  | "snapshot"
  | "core"
  | "events"
  | "steps"
  | "view"

export interface PublishedObject {
  kind: ObjectKind
  sha256: Sha
  bytes: Uint8Array
}

export interface Publication {
  manifest: InteractionManifest
  manifestRef: Ref
  /** Content-addressed objects, deduplicated by hash. */
  objects: Map<Sha, PublishedObject>
  /** Track payloads by object hash, so consumers never re-read bytes. */
  cores: Map<Sha, Core>
  events: Map<Sha, Events>
  steps: Map<Sha, Step[]>
  views: Map<Sha, TraceViewFrame[]>
  /** Display cells of each node, by node ID. */
  cells: Map<Sha, Change[]>
}

export const OBJECT_EXTENSION: Record<ObjectKind, string> = {
  manifest: "json",
  blueprint: "litematic",
  snapshot: "json",
  core: "json",
  events: "json",
  steps: "json",
  view: "json",
}

/** `<sha256>/<kind>.<ext>`, relative to the publication root. */
export function objectPath(object: { kind: ObjectKind; sha256: Sha }): string {
  return `${object.sha256}/${object.kind}.${OBJECT_EXTENSION[object.kind]}`
}

export interface PublishMeta {
  sidecar: Sidecar
  blueprint: Blueprint
  blueprintBytes: Uint8Array
  /** Author camera, text and outline cues, already validated by `parsePresentation`. */
  presentation?: PresentationFile
}

function additionOf(cue: PresentationCue, writes: number): PresentationAddition {
  if ("camera" in cue) return { writes, camera: cue.camera }
  if ("text" in cue) return { writes, text: cue.text, ticks: cue.ticks }
  return { writes, outline: cue.outline }
}

export function publish(graph: Graph, meta: PublishMeta): Publication {
  const objects = new Map<Sha, PublishedObject>()
  const cores = new Map<Sha, Core>()
  const events = new Map<Sha, Events>()
  const steps = new Map<Sha, Step[]>()
  const views = new Map<Sha, TraceViewFrame[]>()
  const cells = new Map<Sha, Change[]>()
  const { sidecar } = meta
  const blockIndexes = indexTraceBlocks(graph, meta.blueprint, sidecar.placementOffset)
  let total = 0
  const put = (kind: ObjectKind, bytes: Uint8Array): Ref => {
    const sha = sha256(bytes)
    if (!objects.has(sha)) {
      total += bytes.length
      if (total > GRAPH_BYTE_LIMIT) {
        throw new SimError("E_GRAPH_BYTE_LIMIT", "published objects too large", {
          completed: total,
          limit: GRAPH_BYTE_LIMIT,
        })
      }
      objects.set(sha, { kind, sha256: sha, bytes })
    }
    return { sha256: sha, bytes: bytes.length }
  }

  const blueprint = put("blueprint", meta.blueprintBytes)
  const nodes: Record<Sha, ManifestNode> = {}
  for (const node of graph.nodes.values()) {
    cells.set(node.id, node.cells)
    const snapshot: SnapshotRef = {
      kind: "snapshot",
      object: put("snapshot", canonicalBytes({ cells: node.cells })),
    }
    const decl = node.decl
    const out = graph.edges.filter((e) => e.source === node.id)
    nodes[node.id] =
      decl.kind === "root"
        ? { snapshot, on: Object.fromEntries(out.map((e) => [e.actionId!, e.id])) }
        : decl.kind === "next"
          ? { snapshot, next: out[0]!.id }
          : { snapshot, stop: true }
  }
  const track = (t: TrackResult): Track => {
    const core = put("core", canonicalBytes(t.core))
    const log = put("events", canonicalBytes(t.events))
    cores.set(core.sha256, t.core)
    events.set(log.sha256, t.events)
    const frames = buildTrace(t.core, t.events, {
      placementOffset: sidecar.placementOffset,
      blockIndexes,
    })
    const runSteps = buildSteps(frames)
    const value = buildTraceView(frames)
    const stepRef = put("steps", canonicalBytes(runSteps))
    const viewRef = put("view", canonicalBytes(value))
    steps.set(stepRef.sha256, runSteps)
    views.set(viewRef.sha256, value)
    return {
      durationGt: t.durationGt,
      core,
      events: log,
      steps: stepRef,
      view: viewRef,
    }
  }
  const branches: Record<Sha, Branch> = {}
  for (const edge of graph.edges) {
    const t = edge.tracks
    branches[edge.id] = {
      sourceNodeId: edge.source,
      targetNodeId: edge.target,
      end: edge.end,
      maxLaps: edge.maxLaps,
      ...("track" in t
        ? { track: track(t.track) }
        : { doorTracks: { lower: track(t.lower), upper: track(t.upper) } }),
    }
  }
  const { presentation } = meta
  if (presentation) {
    for (const cue of presentation.cues) {
      if (!("outline" in cue)) continue
      const { pos } = cue.outline
      const { bounds } = sidecar
      if (!pos.every((value, axis) => value >= bounds.min[axis]! && value <= bounds.max[axis]!)) {
        throw new SimError(
          "E_PRESENTATION_BOUNDS",
          "presentation outline is outside the schematic bounds",
          { pos, bounds },
        )
      }
    }
    const resolved = new Map<Sha, PresentationAddition[]>(
      Object.keys(branches).map((id) => [id, []]),
    )
    for (const cue of presentation.cues) {
      let attached = false
      for (const [id, branch] of Object.entries(branches)) {
        const tracks =
          "track" in branch ? [branch.track] : [branch.doorTracks.lower, branch.doorTracks.upper]
        let writes: number | null = null
        for (const track of tracks) {
          try {
            writes = resolveAnchor(cue.at, steps.get(track.steps.sha256)!)
          } catch (error) {
            // A cue anchored in one door half simply does not exist in the other.
            if (
              error instanceof SimError &&
              error.code === "E_PRESENTATION_ANCHOR" &&
              error.details.matches === 0
            ) {
              continue
            }
            throw error
          }
          break
        }
        if (writes === null) continue
        resolved.get(id)!.push(additionOf(cue, writes))
        attached = true
      }
      if (!attached) {
        throw new SimError("E_PRESENTATION_ANCHOR", "anchor matches no step in any branch", {
          pointer: "/at",
          kind: cue.at.kind,
          block: cue.at.block,
          pos: cue.at.pos,
          matches: 0,
        })
      }
    }
    for (const [id, entries] of resolved) {
      if (entries.length === 0 && presentation.intro.length === 0) continue
      branches[id]!.additions = { intro: [...presentation.intro], presentation: entries }
    }
  }
  const actions: InteractionManifest["actions"] = {}
  for (const [id, { type, at, half }] of sidecar.actions) {
    actions[id] = type === "door" ? { type, at, half } : { type, at }
  }
  const manifest: InteractionManifest = {
    blueprint: { ...blueprint, format: "litematic" },
    placementOffset: sidecar.placementOffset,
    blockIndexes,
    bounds: sidecar.bounds,
    defaultRootNodeId: graph.defaultRootId,
    actions,
    nodes,
    branches,
  }
  const manifestRef = put("manifest", canonicalBytes(manifest))
  return { manifest, manifestRef, objects, cores, events, steps, views, cells }
}

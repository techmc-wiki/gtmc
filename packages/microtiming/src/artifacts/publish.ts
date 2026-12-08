import { SimError } from "../errors"
import { type Graph, sha256, type TrackResult } from "../graph/build"
import type { Blueprint } from "../import/litematic"
import type { Sidecar } from "../import/sidecar"
import {
  type Branch,
  buildSteps,
  buildTrace,
  buildTraceView,
  canonicalBytes,
  canonicalJson,
  type Change,
  type Core,
  type Events,
  type InteractionManifest,
  type ManifestNode,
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
  const coldKey = canonicalJson(graph.coldCells)
  const nodes: Record<Sha, ManifestNode> = {}
  for (const node of graph.nodes.values()) {
    cells.set(node.id, node.cells)
    const snapshot: SnapshotRef =
      canonicalJson(node.cells) === coldKey
        ? { kind: "litematic" }
        : { kind: "snapshot", object: put("snapshot", canonicalBytes({ cells: node.cells })) }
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

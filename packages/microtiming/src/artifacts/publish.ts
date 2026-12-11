import { SimError } from "../errors"
import { type Graph, sha256, type TrackResult } from "../graph/build"
import type { Blueprint } from "../import/litematic"
import { matchAt, type PresentationCue, type PresentationFile } from "../import/presentation"
import { pointerKey, type Sidecar } from "../import/sidecar"
import {
  type Branch,
  buildSteps,
  buildTrace,
  buildTraceView,
  canonicalBytes,
  type Change,
  type Core,
  type DoorHalf,
  type Events,
  type InteractionManifest,
  type ManifestNode,
  type NodePolicy,
  type NodeSnapshot,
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
  /** Content-addressed objects, deduplicated by object path. */
  objects: Map<string, PublishedObject>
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

type CueTarget = { track: Track; half?: DoorHalf }
type EdgeTargets = [CueTarget] | [CueTarget & { half: "lower" }, CueTarget & { half: "upper" }]

function anchorError(pointer: string, message: string): never {
  throw new SimError("E_PRESENTATION_ANCHOR", message, { pointer })
}

function applyCues(
  cues: readonly PresentationCue[],
  pointer: string,
  targets: readonly CueTarget[],
  steps: ReadonlyMap<Sha, Step[]>,
  bounds: InteractionManifest["bounds"],
) {
  for (const [index, { at, ...body }] of cues.entries()) {
    const cuePointer = `${pointer}/${index}`
    const atPointer = `${cuePointer}/at`
    if ("outline" in body) {
      const { pos } = body.outline
      const axes = [0, 1, 2] as const
      if (!axes.every((axis) => pos[axis] >= bounds.min[axis] && pos[axis] <= bounds.max[axis])) {
        throw new SimError(
          "E_PRESENTATION_BOUNDS",
          "presentation outline is outside the schematic bounds",
          { pointer: `${cuePointer}/outline/pos`, pos, bounds },
        )
      }
    }
    let attached = false
    let inRange = false
    for (const { track } of targets) {
      if (at.gameTick !== undefined && at.gameTick > track.durationGt) continue
      inRange = true
      const runSteps = steps.get(track.steps.sha256)! // Each track publishes its steps before cues are resolved.
      let addition: PresentationAddition
      if (at.event === undefined) {
        let writes = 0
        for (const step of runSteps) {
          if (step.tick >= at.gameTick) break
          writes = step.writes
        }
        addition = { tick: at.gameTick, event: null, writes, ...body }
      } else {
        const matches = matchAt(at, runSteps, track.durationGt)
        if (matches.length > 1) {
          anchorError(
            atPointer,
            `anchor matches ${matches.length} steps in a track; use nth to choose one`,
          )
        }
        const [step] = matches
        if (step === undefined) continue
        addition = { tick: step.tick, event: [step.tick, step.seq], writes: step.writes, ...body }
      }
      ;(track.presentation ??= []).push(addition)
      attached = true
    }
    if (!attached) {
      anchorError(
        atPointer,
        targets.length > 0 && !inRange
          ? `gameTick ${at.gameTick} is outside the target track duration`
          : "anchor matches no step in the target tracks",
      )
    }
  }
}

function applyPresentation(
  presentation: PresentationFile,
  graph: Graph,
  branches: Readonly<Record<Sha, Branch>>,
  steps: ReadonlyMap<Sha, Step[]>,
  sidecar: Sidecar,
) {
  const targets: CueTarget[] = []
  const scoped = Object.entries(presentation.branches)
  const byKey = new Map<string, EdgeTargets | null>()
  for (const edge of graph.edges) {
    const branch = branches[edge.id]! // Each edge was published before cues are resolved.
    const branchTargets: EdgeTargets =
      "track" in branch
        ? [{ track: branch.track }]
        : [
            { track: branch.doorTracks.lower, half: "lower" },
            { track: branch.doorTracks.upper, half: "upper" },
          ]
    if (presentation.cues.length) targets.push(...branchTargets)
    if (scoped.length === 0) continue
    const source = graph.nodes.get(edge.source)! // Each edge has a source in this graph.
    if (edge.actionId === null && source.decl.kind !== "next") continue
    for (const label of source.labels) {
      const key = edge.actionId === null ? label : `${label}.${edge.actionId}`
      byKey.set(key, byKey.has(key) ? null : branchTargets)
    }
  }
  applyCues(presentation.cues, "/cues", targets, steps, sidecar.bounds)
  for (const [key, cues] of scoped) {
    const pointer = `/branches/${pointerKey(key)}`
    const branchTargets = byKey.get(key)
    if (branchTargets === undefined) anchorError(pointer, "unknown branch key")
    if (branchTargets === null) anchorError(pointer, "ambiguous branch key")
    if (Array.isArray(cues)) {
      applyCues(cues, pointer, branchTargets, steps, sidecar.bounds)
    } else {
      if (branchTargets.length !== 2) anchorError(pointer, "door halves require a two-track branch")
      for (const target of branchTargets) {
        const halfCues = cues[target.half]
        if (halfCues !== undefined) {
          applyCues(halfCues, `${pointer}/${target.half}`, [target], steps, sidecar.bounds)
        }
      }
    }
  }
}

export function publish(graph: Graph, meta: PublishMeta): Publication {
  const objects = new Map<string, PublishedObject>()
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
    const object = { kind, sha256: sha, bytes }
    const path = objectPath(object)
    if (!objects.has(path)) {
      total += bytes.length
      if (total > GRAPH_BYTE_LIMIT) {
        throw new SimError("E_GRAPH_BYTE_LIMIT", "published objects too large", {
          completed: total,
          limit: GRAPH_BYTE_LIMIT,
        })
      }
      objects.set(path, object)
    }
    return { sha256: sha, bytes: bytes.length }
  }

  const blueprint = put("blueprint", meta.blueprintBytes)
  const nodes: Record<Sha, ManifestNode> = {}
  for (const node of graph.nodes.values()) {
    cells.set(node.id, node.cells)
    const { blockTicks, fluidTicks, blockEvents } = node.record
    const value: NodeSnapshot = { cells: node.cells }
    if (blockTicks.length) value.blockTicks = blockTicks
    if (fluidTicks.length) value.fluidTicks = fluidTicks
    if (blockEvents.length) value.blockEvents = blockEvents
    const snapshot: SnapshotRef = {
      kind: "snapshot",
      object: put("snapshot", canonicalBytes(value)),
    }
    const decl = node.decl
    let policy: NodePolicy
    switch (decl.kind) {
      case "root": {
        const on: Record<string, Sha> = {}
        for (const edge of graph.edges) {
          if (edge.source === node.id && edge.actionId !== null) on[edge.actionId] = edge.id
        }
        policy = node.randomTicks ? { on, randomTicks: node.randomTicks } : { on }
        break
      }
      case "next":
        policy = { next: graph.edges.find((edge) => edge.source === node.id)!.id }
        break
      case "stop":
        policy = node.randomTicks ? { stop: true, randomTicks: node.randomTicks } : { stop: true }
        break
      case "fork":
      case "random":
        policy = { random: decl.branches }
        break
    }
    nodes[node.id] = { snapshot, ...policy }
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
      ...("track" in t
        ? { track: track(t.track) }
        : { doorTracks: { lower: track(t.lower), upper: track(t.upper) } }),
    }
  }
  const { presentation } = meta
  if (presentation) applyPresentation(presentation, graph, branches, steps, sidecar)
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
    ...(presentation?.intro.length ? { intro: presentation.intro } : {}),
  }
  const manifestRef = put("manifest", canonicalBytes(manifest))
  return { manifest, manifestRef, objects, cores, events, steps, views, cells }
}

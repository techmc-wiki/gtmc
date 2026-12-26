import { SimError } from "../errors"
import type { Graph, GraphNode, TrackResult } from "../graph/build"
import type { Blueprint } from "../import/litematic"
import { matchAt, type PresentationCue, type PresentationFile } from "../import/presentation"
import type { GraphSidecar, Sidecar } from "../import/sidecar"
import { pointerKey } from "../import/strict-json"
import {
  type BranchHalves,
  buildSteps,
  buildTrace,
  buildTraceView,
  type Core,
  type DoorHalf,
  type Events,
  type GraphBranch,
  type GraphManifest,
  type GraphTrack,
  type NodePolicy,
  type NodeSnapshot,
  type PresentationAddition,
  type Sha,
  type Step,
  type TraceViewFrame,
} from "../wire"
import { indexTraceBlocks } from "./block-index"

/** One played run. `events` is the raw log behind `steps` and `view`; players do not need it. */
export interface Run {
  core: Core
  events: Events
  steps: Step[]
  view: TraceViewFrame[]
}

/** A built graph as plain objects: nothing is serialized or hashed. */
export interface GraphProjection {
  manifest: GraphManifest
  /** By node ID. */
  snapshots: Map<Sha, NodeSnapshot>
  /** By branch ID. */
  runs: Map<Sha, BranchHalves<Run>>
}

export interface ProjectMeta {
  sidecar: GraphSidecar
  blueprint: Blueprint
  /** Author camera, text and outline cues, already validated by `parsePresentation`. */
  presentation?: PresentationFile
}

type CueTarget = { track: GraphTrack; steps: readonly Step[]; half?: DoorHalf }
type EdgeTargets = [CueTarget] | [CueTarget & { half: "lower" }, CueTarget & { half: "upper" }]

function anchorError(pointer: string, message: string): never {
  throw new SimError("E_PRESENTATION_ANCHOR", message, { pointer })
}

function applyCues(
  cues: readonly PresentationCue[],
  pointer: string,
  targets: readonly CueTarget[],
  bounds: GraphManifest["bounds"],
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
    for (const { track, steps } of targets) {
      if (at.gameTick !== undefined && at.gameTick > track.durationGt) continue
      inRange = true
      let addition: PresentationAddition
      if (at.event === undefined) {
        let writes = 0
        for (const step of steps) {
          if (step.tick >= at.gameTick) break
          writes = step.writes
        }
        addition = { tick: at.gameTick, event: null, writes, ...body }
      } else {
        const matches = matchAt(at, steps, track.durationGt)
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
  branches: Readonly<Record<Sha, GraphBranch>>,
  runs: ReadonlyMap<Sha, BranchHalves<Run>>,
  sidecar: GraphSidecar,
) {
  const targets: CueTarget[] = []
  const scoped = Object.entries(presentation.branches)
  const byKey = new Map<string, EdgeTargets | null>()
  for (const edge of graph.edges) {
    // Each edge was projected before cues are resolved.
    const branch = branches[edge.id]!
    const { lower, upper } = runs.get(edge.id)!
    const branchTargets: EdgeTargets =
      "track" in branch
        ? [{ track: branch.track, steps: lower.steps }]
        : [
            { track: branch.doorTracks.lower, steps: lower.steps, half: "lower" },
            { track: branch.doorTracks.upper, steps: upper!.steps, half: "upper" },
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
  applyCues(presentation.cues, "/cues", targets, sidecar.bounds)
  for (const [key, cues] of scoped) {
    const pointer = `/branches/${pointerKey(key)}`
    const branchTargets = byKey.get(key)
    if (branchTargets === undefined) anchorError(pointer, "unknown branch key")
    if (branchTargets === null) anchorError(pointer, "ambiguous branch key")
    if (Array.isArray(cues)) {
      applyCues(cues, pointer, branchTargets, sidecar.bounds)
    } else {
      if (branchTargets.length !== 2) anchorError(pointer, "door halves require a two-track branch")
      for (const target of branchTargets) {
        const halfCues = cues[target.half]
        if (halfCues !== undefined) {
          applyCues(halfCues, `${pointer}/${target.half}`, [target], sidecar.bounds)
        }
      }
    }
  }
}

export function declaredActions(sidecar: Sidecar): GraphManifest["actions"] {
  const actions: GraphManifest["actions"] = {}
  for (const [id, { type, at, half }] of sidecar.actions) {
    actions[id] = type === "door" ? { type, at, half } : { type, at }
  }
  return actions
}

function policyOf(graph: Graph, node: GraphNode): NodePolicy {
  const { decl, randomTicks } = node
  switch (decl.kind) {
    case "root": {
      const on: Record<string, Sha> = {}
      for (const edge of graph.edges) {
        if (edge.source === node.id && edge.actionId !== null) on[edge.actionId] = edge.id
      }
      return randomTicks ? { on, randomTicks } : { on }
    }
    case "next":
      return { next: graph.edges.find((edge) => edge.source === node.id)!.id }
    case "stop":
      return randomTicks ? { stop: true, randomTicks } : { stop: true }
    case "fork":
    case "random":
      return { random: decl.branches }
  }
}

export function projectGraph(
  graph: Graph,
  { sidecar, blueprint, presentation }: ProjectMeta,
): GraphProjection {
  const { placementOffset } = sidecar
  // buildGraph appends edges in BFS order, sorting each root's outgoing edges by action ID.
  function* logs() {
    for (const { tracks } of graph.edges) {
      const { events } = "track" in tracks ? tracks.track : tracks.lower
      yield events.entryFrame
      yield* events.frames
    }
  }
  const blockIndexes = indexTraceBlocks(logs(), blueprint, placementOffset)

  const nodes: Record<Sha, NodePolicy> = {}
  const snapshots = new Map<Sha, NodeSnapshot>()
  for (const node of graph.nodes.values()) {
    const { blockTicks, fluidTicks, blockEvents } = node.record
    const snapshot: NodeSnapshot = { cells: node.cells }
    if (blockTicks.length) snapshot.blockTicks = blockTicks
    if (fluidTicks.length) snapshot.fluidTicks = fluidTicks
    if (blockEvents.length) snapshot.blockEvents = blockEvents
    snapshots.set(node.id, snapshot)
    nodes[node.id] = policyOf(graph, node)
  }

  const runOf = ({ core, events }: TrackResult): Run => {
    const frames = buildTrace(core, events, { placementOffset, blockIndexes })
    return { core, events, steps: buildSteps(frames), view: buildTraceView(frames) }
  }
  const branches: Record<Sha, GraphBranch> = {}
  const runs = new Map<Sha, BranchHalves<Run>>()
  for (const { id, source, target, end, tracks } of graph.edges) {
    const ends = { sourceNodeId: source, targetNodeId: target, end }
    if ("track" in tracks) {
      const { track } = tracks
      branches[id] = { ...ends, track: { durationGt: track.durationGt } }
      runs.set(id, { lower: runOf(track), upper: null })
    } else {
      const { lower, upper } = tracks
      branches[id] = {
        ...ends,
        doorTracks: {
          lower: { durationGt: lower.durationGt },
          upper: { durationGt: upper.durationGt },
        },
      }
      runs.set(id, { lower: runOf(lower), upper: runOf(upper) })
    }
  }
  if (presentation) applyPresentation(presentation, graph, branches, runs, sidecar)

  const manifest: GraphManifest = {
    placementOffset,
    blockIndexes,
    bounds: sidecar.bounds,
    defaultRootNodeId: graph.defaultRootId,
    actions: declaredActions(sidecar),
    nodes,
    branches,
    ...(presentation?.intro.length ? { intro: presentation.intro } : {}),
  }
  return { manifest, snapshots, runs }
}

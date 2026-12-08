import { createHash } from "node:crypto"

import { SimError } from "../errors"
import { type EdgeDecl, NODE_LABEL, type NodeDecl, type Sidecar } from "../import/sidecar"
import { doorHalves } from "../rules/openable"
import {
  canonicalJson,
  type Branch,
  type Change,
  type Core,
  type Events,
  type PickSite,
  type Pos,
  type RandomTicks,
  type Sha,
  type WeightedBranch,
} from "../wire"
import { CheckedRandom } from "../world/random"
import {
  type ActionInput,
  type CheckpointRecord,
  type Frame,
  type RandomTickCandidate,
  type Randomness,
  type SimContext,
  World,
} from "../world/world"
import { checkpointIdentity } from "./identity"

export const GRAPH_LIMITS = { nodes: 64, edges: 128, edgeGt: 1200, graphGt: 8192 } as const
const DEFAULT_MAX_LAPS = 8

export interface TrackResult {
  durationGt: number
  core: Core
  events: Events
}

type EndCondition = "quiet" | number
type TrackRun = { track: TrackResult; record: CheckpointRecord; remaining?: EndCondition }
type ActionInputs = [ActionInput] | [ActionInput, ActionInput]
type GraphDecl = NodeDecl | { kind: "random"; ticks: EndCondition; branches: WeightedBranch[] }
type ChoiceKey =
  | readonly ["random", readonly number[], number | null]
  | readonly ["randomTick", Pos, readonly number[], number | null]

class RandomCut {
  constructor(
    readonly tick: number,
    readonly draw: { kind: "pick"; weights: readonly number[] } | { kind: "sample" },
  ) {}
}

type Script = { picks: readonly number[]; sample: number | null }

class ScriptedRandomness implements Randomness {
  tick = 0
  private pickIndex = 0
  private streamIndex = 0

  constructor(
    private readonly nodeId: Sha,
    private readonly samples: number,
    private readonly script: Script | undefined,
  ) {}

  pick(_site: PickSite, _pos: Pos, weights: readonly number[]): number {
    const pick = this.tick === 1 ? this.script?.picks[this.pickIndex++] : undefined
    if (pick === undefined) throw new RandomCut(this.tick, { kind: "pick", weights })
    return pick
  }

  sample() {
    const sample = this.tick === 1 ? this.script?.sample : undefined
    if (sample === undefined || sample === null) throw new RandomCut(this.tick, { kind: "sample" })
    const hash = sha256(canonicalJson([this.nodeId, sample, this.streamIndex++]))
    return Object.assign(new CheckedRandom(BigInt(`0x${hash.slice(0, 16)}`)), {
      sample,
      samples: this.samples,
    })
  }
}

export interface GraphNode {
  id: Sha
  /** First arrival, including its real pitches, supplies the snapshot and all outgoing tracks. */
  record: CheckpointRecord
  /** Canonical identity bytes, not the checkpoint used to resume simulation. */
  text: string
  /** Every label bound to this state, in binding order; the first one owns the policy. */
  labels: string[]
  decl: GraphDecl
  randomTicks?: RandomTicks
  cells: Change[]
}

export interface GraphEdge {
  id: Sha
  source: Sha
  target: Sha
  actionId: string | null
  end: Branch["end"]
  maxLaps?: number
  /** One track, or one per door half when the action does not name a half. */
  tracks: { track: TrackResult } | { lower: TrackResult; upper: TrackResult }
}

export interface Graph {
  defaultRootId: Sha
  coldCells: Change[]
  nodes: Map<Sha, GraphNode>
  labelToNode: Map<string, Sha>
  edges: GraphEdge[]
}

export function sha256(text: string | Uint8Array): Sha {
  return createHash("sha256").update(text).digest("hex")
}

export function edgeId(
  source: Sha,
  actionId: string | null,
  choiceKey: ChoiceKey | null = null,
): Sha {
  return sha256(
    canonicalJson(
      choiceKey === null ? ["edge-v1", source, actionId] : ["edge-v1", source, actionId, choiceKey],
    ),
  )
}

/** The first differing field of two canonical records, e.g. `blockTicks[0][2]: 1 ≠ 2`. */
export function firstDifference(a: unknown, b: unknown, path = ""): string | null {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return a === b ? null : `${path || "/"}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return `${path}.length: ${a.length} ≠ ${b.length}`
      const d = firstDifference(a[i], b[i], `${path}[${i}]`)
      if (d) return d
    }
    return null
  }
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  for (const key of [...new Set([...Object.keys(ra), ...Object.keys(rb)])].toSorted()) {
    const d = firstDifference(ra[key], rb[key], path ? `${path}.${key}` : key)
    if (d) return d
  }
  return null
}

const edgePolicy = (e: { ticks: unknown; to: string; maxLaps?: number }) => ({
  ticks: e.ticks,
  to: e.to,
  maxLaps: e.maxLaps,
})

/** Policy of a label for merge checks; the JSON pointer is provenance, not policy. */
function policy(decl: GraphDecl): string {
  if (decl.kind === "root") {
    return canonicalJson({
      on: Object.fromEntries([...decl.on].map(([k, e]) => [k, edgePolicy(e)])),
    })
  }
  if (decl.kind === "next") return canonicalJson({ next: edgePolicy(decl.next) })
  if (decl.kind === "random") return canonicalJson({ random: decl.ticks })
  return canonicalJson({ stop: true })
}

/** Compiles the reachable graph, including missing quiet edges at explored roots. */
export function buildGraph(ctx: SimContext, sidecar: Sidecar, cold: World): Graph {
  const nodes = new Map<Sha, GraphNode>()
  const labelToNode = new Map<string, Sha>()
  const edges: GraphEdge[] = []
  let graphGt = 0
  const explore = sidecar.explore
  const exploredRoot: NodeDecl = { kind: "root", on: new Map() }
  const quietNodes = new Set<Sha>()

  const addNode = (
    label: string,
    id: Sha,
    record: CheckpointRecord,
    text: string,
    decl: GraphDecl,
  ) => {
    if (nodes.size >= GRAPH_LIMITS.nodes) {
      throw new SimError("E_GRAPH_NODE_LIMIT", "too many nodes", {
        completed: nodes.size,
        limit: GRAPH_LIMITS.nodes,
      })
    }
    nodes.set(id, {
      id,
      record,
      text,
      labels: [label],
      decl,
      cells: World.restore(ctx, record).displayCells(),
    })
    labelToNode.set(label, id)
  }

  const matchIdentity = (id: Sha, text: string, pointer: string) => {
    const node = nodes.get(id)
    if (node && node.text !== text) {
      throw new SimError("E_STATE_HASH_COLLISION", "equal hashes, different states", { pointer })
    }
    return node
  }

  const bind = (
    label: string,
    record: CheckpointRecord,
    pointer: string,
    text: string,
    id: Sha,
  ) => {
    const bound = labelToNode.get(label)
    if (bound !== undefined) {
      const existing = nodes.get(bound)!
      if (existing.text === text) return bound
      if (bound === id) {
        throw new SimError("E_STATE_HASH_COLLISION", "equal hashes, different states", { pointer })
      }
      throw new SimError("E_TARGET_STATE_MISMATCH", `edge end state differs from node "${label}"`, {
        pointer,
        expected: bound,
        actual: id,
        firstDifference: firstDifference(JSON.parse(existing.text), JSON.parse(text)),
      })
    }
    const decl = sidecar.nodes.get(label)!
    const merged = matchIdentity(id, text, pointer)
    if (merged) {
      if (policy(merged.decl) !== policy(decl)) {
        throw new SimError(
          "E_NODE_POLICY_CONFLICT",
          `labels "${merged.labels[0]}" and "${label}" share a state but not a policy`,
          {
            pointer,
          },
        )
      }
      merged.labels.push(label)
      labelToNode.set(label, id)
    } else {
      addNode(label, id, record, text, decl)
    }
    return id
  }

  const runTrack = (
    source: GraphNode,
    action: ActionInput | null,
    ticks: EndCondition,
    pointer: string,
    script?: Script,
    randomTick?: Pos,
  ): TrackRun => {
    const simulate = (end: EndCondition) => {
      const randomness = new ScriptedRandomness(source.id, sidecar.randomSamples, script)
      const world = World.restore(ctx, source.record, randomness)
      let entry: Frame
      try {
        entry = world.entry(action)
      } catch (error) {
        if (!(error instanceof RandomCut)) throw error
        throw new SimError("E_ENGINE_FAULT", "random draw in an entry frame", { pointer })
      }
      const core: Core = { entryFrame: entry.core, frames: [] }
      const events: Events = { entryFrame: entry.events, frames: [] }
      while (
        end === "quiet"
          ? (randomness.tick === 0 && script !== undefined) || !world.isQuiet()
          : randomness.tick < end
      ) {
        if (core.frames.length >= GRAPH_LIMITS.edgeGt) {
          throw new SimError("E_EDGE_TICK_LIMIT", "edge runs too long", {
            pointer,
            completed: core.frames.length,
            limit: GRAPH_LIMITS.edgeGt,
          })
        }
        if (graphGt >= GRAPH_LIMITS.graphGt) {
          throw new SimError("E_GRAPH_TICK_LIMIT", "graph simulates too many ticks", {
            pointer,
            completed: graphGt,
            limit: GRAPH_LIMITS.graphGt,
          })
        }
        graphGt++
        randomness.tick++
        const frame = world.step(randomness.tick === 1 ? randomTick : undefined)
        core.frames.push(frame.core)
        events.frames.push(frame.events)
      }
      return { track: { durationGt: core.frames.length, core, events }, record: world.record() }
    }
    try {
      return simulate(ticks)
    } catch (error) {
      if (!(error instanceof RandomCut) || (error.tick === 1 && script !== undefined)) throw error
      if (!explore) {
        throw new SimError("E_RANDOM_NEEDS_EXPLORE", "random draws require exploration", {
          pointer,
        })
      }
      const completed = error.tick - 1
      return { ...simulate(completed), remaining: ticks === "quiet" ? ticks : ticks - completed }
    }
  }

  const enumerate = (node: GraphNode, ticks: EndCondition, pointer: string, randomTick?: Pos) => {
    const pending: { script: Script; weight: number }[] = [
      { script: { picks: [], sample: null }, weight: 1 },
    ]
    const outcomes: { script: Script; weight: number; run: TrackRun }[] = []
    for (let next = pending.pop(); next; next = pending.pop()) {
      const { script, weight } = next
      try {
        outcomes.push({
          script,
          weight,
          run: runTrack(node, null, ticks, pointer, script, randomTick),
        })
      } catch (error) {
        if (!(error instanceof RandomCut)) throw error
        if (error.draw.kind === "pick") {
          const { weights } = error.draw
          for (let pick = weights.length - 1; pick >= 0; pick--) {
            // The loop visits only indexes within this dense weight list.
            const p = weights[pick]!
            if (p > 0) {
              pending.push({
                script: { ...script, picks: [...script.picks, pick] },
                weight: weight * p,
              })
            }
          }
        } else {
          for (let sample = sidecar.randomSamples - 1; sample >= 0; sample--) {
            pending.push({
              script: { picks: script.picks, sample },
              weight: weight / sidecar.randomSamples,
            })
          }
        }
      }
    }
    outcomes.sort(({ script: a }, { script: b }) => {
      for (const [i, pick] of a.picks.entries()) {
        const other = b.picks[i]
        if (other === undefined) return 1
        if (pick !== other) return pick - other
      }
      return a.picks.length - b.picks.length || (a.sample ?? -1) - (b.sample ?? -1)
    })
    return outcomes
  }

  /** The concrete inputs of a declared action at this root: one per clickable door half. */
  const inputsFor = (world: World, actionId: string): ActionInputs => {
    const action = sidecar.actions.get(actionId)!
    if (action.type !== "door") return [{ id: actionId, type: action.type, at: action.at }]
    const halves = doorHalves(world, action.at)
    if (action.half) {
      return [{ id: actionId, type: "door", at: halves[action.half], half: action.half }]
    }
    return [
      { id: actionId, type: "door", at: halves.lower, half: "lower" },
      { id: actionId, type: "door", at: halves.upper, half: "upper" },
    ]
  }

  const validateAction = (
    node: GraphNode,
    world: World,
    actionId: string,
    claimed: Map<string, string>,
    generated: boolean,
  ) => {
    const action = sidecar.actions.get(actionId)!
    const pointer = `/actions/${actionId}`
    if (world.cellOf(action.at) < 0) {
      throw new SimError("E_ACTION_OUTSIDE", `action ${actionId} targets outside the domain`, {
        pointer,
        pos: action.at,
      })
    }
    const state = world.getState(action.at)
    const type = ctx.states.typeOf(state)
    const reason =
      type.action !== action.type
        ? "type_mismatch"
        : type.behavior.checkAction?.(world, action.at, state)
    if (reason) {
      if (generated) return
      throw new SimError("E_ACTION_TARGET", `action ${actionId}: ${reason}`, {
        pointer,
        reason,
        node: node.labels[0],
        pos: action.at,
        state: ctx.states.get(state).name,
      })
    }
    const inputs = inputsFor(world, actionId)
    for (const input of inputs) {
      const key = input.at.join(",")
      const other = claimed.get(key)
      if (other) {
        throw new SimError(
          "E_INTERACTION_SCHEMA",
          `actions ${other} and ${actionId} share a position`,
          { pointer: `/nodes/${node.labels[0]}/on/${actionId}` },
        )
      }
      claimed.set(key, actionId)
    }
    return inputs
  }

  const pushEdge = (edge: GraphEdge) => {
    if (edges.length >= GRAPH_LIMITS.edges) {
      throw new SimError("E_GRAPH_EDGE_LIMIT", "too many edges", {
        completed: edges.length,
        limit: GRAPH_LIMITS.edges,
      })
    }
    edges.push(edge)
  }

  const resolveTarget = (
    run: TrackRun,
    text: string,
    generated: string,
    pointer: string,
    end: Branch["end"],
    declared?: EdgeDecl,
  ) => {
    const id = sha256(text)
    if (end === "quiet") quietNodes.add(id)
    if (declared) return bind(declared.to, run.record, `${pointer}/to`, text, id)
    const merged = matchIdentity(id, text, pointer)
    const remaining = run.remaining
    if (merged) {
      const previous = merged.decl.kind === "random" ? merged.decl.ticks : undefined
      if (previous !== remaining) {
        throw new SimError(
          "E_NODE_POLICY_CONFLICT",
          `node "${merged.labels[0]}" has conflicting end conditions`,
          { pointer },
        )
      }
    } else {
      if (!NODE_LABEL.test(generated)) {
        throw new SimError(
          "E_INTERACTION_SCHEMA",
          `generated label "${generated}" exceeds 128 characters`,
          { pointer },
        )
      }
      addNode(
        generated,
        id,
        run.record,
        text,
        remaining === undefined
          ? exploredRoot
          : {
              kind: "random",
              ticks: remaining,
              branches: [],
            },
      )
    }
    return id
  }

  const runEdge = (
    node: GraphNode,
    actionId: string | null,
    inputs: ActionInputs | [null],
    declared?: EdgeDecl,
  ) => {
    const label = node.labels[0]!
    const pointer = declared?.pointer ?? `/nodes/${label}/on/${actionId}`
    const ticks = declared?.ticks ?? "quiet"
    const first = runTrack(node, inputs[0], ticks, pointer)
    const second = inputs[1] && runTrack(node, inputs[1], ticks, pointer)
    const text = canonicalJson(checkpointIdentity(first.record))
    if (second) {
      const otherText = canonicalJson(checkpointIdentity(second.record))
      if (text !== otherText || first.remaining !== second.remaining) {
        throw new SimError("E_DOOR_HALF_STATE_MISMATCH", "the two door halves end differently", {
          pointer,
          firstDifference: firstDifference(JSON.parse(text), JSON.parse(otherText)),
        })
      }
    }
    const end = first.remaining !== undefined ? "random" : ticks === "quiet" ? "quiet" : "fixed"
    const target = resolveTarget(
      first,
      text,
      `${label}.${actionId ?? "next"}`,
      pointer,
      end,
      declared,
    )
    pushEdge({
      id: edgeId(node.id, actionId),
      source: node.id,
      target,
      actionId,
      end,
      maxLaps: declared?.maxLaps,
      tracks: second ? { lower: first.track, upper: second.track } : { track: first.track },
    })
  }

  const runChoices = (
    node: GraphNode,
    ticks: EndCondition,
    branches: WeightedBranch[],
    candidates?: readonly RandomTickCandidate[],
  ) => {
    const label = node.labels[0]!
    const pointer = `/nodes/${label}`
    const sameTrack = new Map<string, WeightedBranch>()
    const total = candidates?.reduce((sum, { chance }) => sum + (3 / 4096) * chance, 0) ?? 0
    for (const candidate of candidates ?? [null]) {
      const rate = candidate ? ((3 / 4096) * candidate.chance) / total : 1
      for (const {
        script: { picks, sample },
        run,
        weight,
      } of enumerate(node, ticks, pointer, candidate?.pos)) {
        const end = run.remaining !== undefined ? "random" : ticks === "quiet" ? "quiet" : "fixed"
        const text = canonicalJson(checkpointIdentity(run.record))
        const generated = `${label}.${branches.length}${candidate ? "t" : ""}`
        const target = resolveTarget(run, text, generated, pointer, end)
        const key = canonicalJson([target, run.track.core])
        const existing = sameTrack.get(key)
        if (existing) {
          existing.weight += rate * weight
          continue
        }
        const choice: ChoiceKey = candidate
          ? ["randomTick", candidate.pos, picks, sample]
          : ["random", picks, sample]
        const id = edgeId(node.id, null, choice)
        pushEdge({ id, source: node.id, target, actionId: null, end, tracks: { track: run.track } })
        const branch = { branch: id, weight: rate * weight }
        branches.push(branch)
        sameTrack.set(key, branch)
      }
    }
    return total
  }

  for (const actionId of explore ?? []) {
    const { at } = sidecar.actions.get(actionId)!
    if (cold.cellOf(at) < 0) {
      throw new SimError("E_ACTION_OUTSIDE", `action ${actionId} targets outside the domain`, {
        pointer: `/actions/${actionId}`,
        pos: at,
      })
    }
  }
  const record = cold.record()
  const text = canonicalJson(checkpointIdentity(record))
  const defaultRootId = sha256(text)
  quietNodes.add(defaultRootId)
  addNode(
    sidecar.defaultRoot,
    defaultRootId,
    record,
    text,
    explore ? exploredRoot : sidecar.nodes.get(sidecar.defaultRoot)!,
  )
  // Map iteration consumes newly bound states in insertion order (FIFO).
  for (const node of nodes.values()) {
    const { decl } = node
    if (decl.kind === "random") {
      runChoices(node, decl.ticks, decl.branches)
      continue
    }
    if (decl.kind === "next") {
      runEdge(node, null, [null], decl.next)
      continue
    }
    const world = World.restore(ctx, node.record)
    if (decl.kind === "root") {
      const actionIds = explore ?? [...decl.on.keys()].toSorted()
      const claimed = new Map<string, string>()
      // Validate all picks against the same source state before running any branch.
      const uses = actionIds.flatMap((actionId) => {
        const inputs = validateAction(node, world, actionId, claimed, explore !== undefined)
        return inputs ? [{ actionId, inputs }] : []
      })
      for (const { actionId, inputs } of uses) {
        runEdge(node, actionId, inputs, decl.on.get(actionId))
      }
      if (!uses.length) {
        if (node.id === defaultRootId) {
          throw new SimError("E_INTERACTION_SCHEMA", "default root has no usable actions", {
            pointer: "/defaultRoot",
          })
        }
        node.decl = { kind: "stop" }
      }
    }
    if (explore && quietNodes.has(node.id)) {
      const candidates = world.randomTickCandidates()
      if (candidates.length) {
        const branches: WeightedBranch[] = []
        const totalRate = runChoices(node, "quiet", branches, candidates)
        node.randomTicks = { waitGt: Math.round(1 / totalRate), branches }
      }
    }
  }

  if (!explore) {
    for (const id of quietNodes) {
      const node = nodes.get(id)!
      if (node.decl.kind === "next") continue
      if (World.restore(ctx, node.record).randomTickCandidates().length) {
        throw new SimError("E_RANDOM_NEEDS_EXPLORE", "random ticks require exploration", {
          pointer: `/nodes/${node.labels[0]}`,
        })
      }
    }
  }

  for (const label of sidecar.nodes.keys()) {
    if (!labelToNode.has(label)) {
      throw new SimError(
        "E_UNREACHABLE_NODE",
        `node "${label}" is unreachable from the default root`,
        {
          pointer: `/nodes/${label}`,
        },
      )
    }
  }
  assignLaps(nodes, edges)
  return { defaultRootId, coldCells: cold.displayCells(), nodes, labelToNode, edges }
}

/**
 * Finds the fully automatic cycles (non-root nodes chained by `next`) and gives each exactly one
 * lap-counting edge: the declared one, or the edge leaving the node with the smallest label.
 */
function assignLaps(nodes: Map<Sha, GraphNode>, edges: GraphEdge[]) {
  const nextEdge = new Map<Sha, GraphEdge>()
  for (const e of edges) if (nodes.get(e.source)!.decl.kind === "next") nextEdge.set(e.source, e)
  const inCycle = new Set<GraphEdge>()
  const state = new Map<Sha, "visiting" | "done">()
  for (const start of nextEdge.keys()) {
    const path: Sha[] = []
    let at: Sha | undefined = start
    while (at !== undefined && nextEdge.has(at) && !state.has(at)) {
      state.set(at, "visiting")
      path.push(at)
      at = nextEdge.get(at)!.target
    }
    if (at !== undefined && state.get(at) === "visiting") {
      const cycle = path.slice(path.indexOf(at)).map((n) => nextEdge.get(n)!)
      cycle.forEach((e) => inCycle.add(e))
      const declared = cycle.filter((e) => e.maxLaps !== undefined)
      if (declared.length > 1) {
        throw new SimError(
          "E_INTERACTION_SCHEMA",
          "an automatic cycle declares maxLaps more than once",
          {
            pointer: `/nodes/${nodes.get(declared[1]!.source)!.labels[0]}/next/maxLaps`,
          },
        )
      }
      if (declared.length === 0) {
        const smallest = (e: GraphEdge) => [...nodes.get(e.source)!.labels].toSorted()[0]!
        cycle.toSorted((a, b) => (smallest(a) < smallest(b) ? -1 : 1))[0]!.maxLaps =
          DEFAULT_MAX_LAPS
      }
    }
    for (const n of path) state.set(n, "done")
  }
  for (const e of edges) {
    if (e.maxLaps !== undefined && !inCycle.has(e)) {
      throw new SimError("E_INTERACTION_SCHEMA", "maxLaps outside an automatic cycle", {
        pointer: `/nodes/${nodes.get(e.source)!.labels[0]}/next/maxLaps`,
      })
    }
  }
}

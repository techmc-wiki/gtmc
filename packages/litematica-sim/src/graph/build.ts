import { createHash } from "node:crypto"

import { SimError } from "../errors"
import { type EdgeDecl, NODE_LABEL, type NodeDecl, type Sidecar } from "../import/sidecar"
import { doorHalves } from "../rules/openable"
import {
  canonicalJson,
  type Change,
  type Core,
  type DoorHalf,
  type Events,
  type Sha,
} from "../wire"
import { type ActionInput, type CheckpointRecord, type SimContext, World } from "../world/world"
import { checkpointIdentity } from "./identity"

export const GRAPH_LIMITS = { nodes: 64, edges: 128, edgeGt: 1200, graphGt: 8192 } as const
const DEFAULT_MAX_LAPS = 8

export interface TrackResult {
  durationGt: number
  core: Core
  events: Events
}

export interface GraphNode {
  id: Sha
  /** First arrival, including its real pitches, supplies the snapshot and all outgoing tracks. */
  record: CheckpointRecord
  /** Canonical identity bytes, not the checkpoint used to resume simulation. */
  text: string
  /** Every label bound to this state, in binding order; the first one owns the policy. */
  labels: string[]
  decl: NodeDecl
  cells: Change[]
}

export interface GraphEdge {
  id: Sha
  source: Sha
  target: Sha
  actionId: string | null
  end: "quiet" | "fixed"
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

export function edgeId(source: Sha, actionId: string | null): Sha {
  return sha256(canonicalJson(["edge-v1", source, actionId]))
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
function policy(decl: NodeDecl): string {
  if (decl.kind === "root") {
    return canonicalJson({
      on: Object.fromEntries([...decl.on].map(([k, e]) => [k, edgePolicy(e)])),
    })
  }
  if (decl.kind === "next") return canonicalJson({ next: edgePolicy(decl.next) })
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

  const addNode = (
    label: string,
    id: Sha,
    record: CheckpointRecord,
    text: string,
    decl: NodeDecl,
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
    ticks: "quiet" | number,
    pointer: string,
    identity: Sha,
  ) => {
    // The two door tracks start with the same stream; each track consumes its own draws.
    let seed: number | undefined
    let draw = 0
    const randomSlot = (bound: number) => {
      seed ??= Number.parseInt(sha256(canonicalJson([source.id, identity])).slice(0, 8), 16)
      const limit = 0x100000000 - (0x100000000 % bound)
      let value: number
      do {
        // Mulberry32, indexed by draw rather than part of the checkpoint.
        let x = (seed + Math.imul(draw++ + 1, 0x6d2b79f5)) | 0
        x = Math.imul(x ^ (x >>> 15), x | 1)
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
        value = (x ^ (x >>> 14)) >>> 0
      } while (value >= limit)
      return value % bound
    }
    const world = World.restore(ctx, source.record, randomSlot)
    const entry = world.entry(action)
    const core: Core = { version: 1, kind: "core", entryFrame: entry.core, frames: [] }
    const events: Events = { version: 1, kind: "events", entryFrame: entry.events, frames: [] }
    const more = (n: number) => (ticks === "quiet" ? !world.isQuiet() : n < ticks)
    while (more(core.frames.length)) {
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
      const frame = world.step()
      core.frames.push(frame.core)
      events.frames.push(frame.events)
    }
    const end = world.record()
    const track = { durationGt: core.frames.length, core, events }
    return { track, end }
  }

  /** The concrete inputs of a declared action at this root: one per clickable door half. */
  const inputsFor = (world: World, actionId: string): ActionInput[] => {
    const action = sidecar.actions.get(actionId)!
    if (action.type !== "door") return [{ id: actionId, type: action.type, at: action.at }]
    const halves = doorHalves(world, action.at)
    const which: DoorHalf[] = action.half ? [action.half] : ["lower", "upper"]
    return which.map((half) => ({ id: actionId, type: "door", at: halves[half], half }))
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

  const runEdge = (
    node: GraphNode,
    actionId: string | null,
    inputs: (ActionInput | null)[],
    declared?: EdgeDecl,
  ) => {
    if (edges.length >= GRAPH_LIMITS.edges) {
      throw new SimError("E_GRAPH_EDGE_LIMIT", "too many edges", {
        completed: edges.length,
        limit: GRAPH_LIMITS.edges,
      })
    }
    const label = node.labels[0]!
    const pointer = declared?.pointer ?? `/nodes/${label}/on/${actionId}`
    const identity = edgeId(node.id, actionId)
    const ticks = declared?.ticks ?? "quiet"
    const [first, second] = inputs.map((input) => runTrack(node, input, ticks, pointer, identity))
    const end = first!.end
    const text = canonicalJson(checkpointIdentity(end))
    const otherEndText = second && canonicalJson(checkpointIdentity(second.end))
    if (otherEndText !== undefined && text !== otherEndText) {
      throw new SimError("E_DOOR_HALF_STATE_MISMATCH", "the two door halves end differently", {
        pointer,
        firstDifference: firstDifference(JSON.parse(text), JSON.parse(otherEndText)),
      })
    }
    const id = sha256(text)
    let target: Sha
    if (declared) {
      target = bind(declared.to, end, `${pointer}/to`, text, id)
    } else {
      target = id
      if (!matchIdentity(id, text, pointer)) {
        const generated = `${label}.${actionId}`
        if (!NODE_LABEL.test(generated)) {
          throw new SimError(
            "E_INTERACTION_SCHEMA",
            `generated label "${generated}" exceeds 128 characters`,
            {
              pointer,
            },
          )
        }
        addNode(generated, id, end, text, exploredRoot)
      }
    }
    edges.push({
      id: identity,
      source: node.id,
      target,
      actionId,
      end: ticks === "quiet" ? "quiet" : "fixed",
      maxLaps: declared?.maxLaps,
      tracks: second ? { lower: first!.track, upper: second.track } : { track: first!.track },
    })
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
    if (decl.kind === "next") runEdge(node, null, [null], decl.next)
    if (decl.kind !== "root") continue
    const actionIds = explore ?? [...decl.on.keys()].toSorted()
    const world = World.restore(ctx, node.record)
    const claimed = new Map<string, string>()
    // Validate all picks against the same source state before running any branch.
    const uses = actionIds.flatMap((actionId) => {
      const inputs = validateAction(node, world, actionId, claimed, explore !== undefined)
      return inputs ? [{ actionId, inputs }] : []
    })
    for (const { actionId, inputs } of uses) runEdge(node, actionId, inputs, decl.on.get(actionId))
    if (!uses.length) {
      if (node.id === defaultRootId) {
        throw new SimError("E_INTERACTION_SCHEMA", "default root has no usable actions", {
          pointer: "/defaultRoot",
        })
      }
      node.decl = { kind: "stop" }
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
  for (const e of edges) if (e.actionId === null) nextEdge.set(e.source, e)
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

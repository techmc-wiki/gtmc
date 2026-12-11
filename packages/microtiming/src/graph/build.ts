import { createHash } from "node:crypto"

import { SimError } from "../errors"
import { type EdgeDecl, type GraphSidecar, NODE_LABEL, type NodeDecl } from "../import/sidecar"
import { doorHalves } from "../rules/openable"
import {
  canonicalJson,
  type Branch,
  type Change,
  type Core,
  type Events,
  isRecord,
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
  type RandomTickCandidate,
  type Randomness,
  type SimContext,
  World,
} from "../world/world"
import { checkpointIdentity } from "./identity"

export const GRAPH_LIMITS = { nodes: 64, edges: 128, edgeGt: 1200, graphGt: 8192 } as const

export interface TrackResult {
  durationGt: number
  core: Core
  events: Events
}

/** "auto" (explore only): run until quiet, a known node, or a repeat of an earlier tick of this run. */
type EndCondition = "quiet" | "auto" | "entry" | number
type RunEnd =
  | { kind: "quiet" }
  | { kind: "ticks" }
  | { kind: "node" }
  | { kind: "cycle"; period: number }
  | { kind: "random" }
  | { kind: "fork" }
type TrackRun = { track: TrackResult; record: CheckpointRecord; text: string; end: RunEnd }
type ActionInputs = [ActionInput] | [ActionInput, ActionInput]
type EntryChoice = { source: GraphNode; action: ActionInput }
type GraphDecl =
  | NodeDecl
  | { kind: "random" | "fork"; branches: WeightedBranch[]; entry?: EntryChoice }
type Choice =
  | readonly ["random", readonly number[], number | null]
  | readonly ["randomTick", Pos, readonly number[], number | null]
  | readonly ["seed", number]
  | readonly ["randomTick", Pos, "seed", number]
type ChoiceKey = Choice | readonly [string, Choice]

class RandomCut {
  constructor(
    readonly tick: number,
    readonly draw: { kind: "pick"; weights: readonly number[] } | { kind: "sample" },
  ) {}
}

type Script = { picks: readonly number[]; sample: number | null; samples: number }
type Seed = { seed: number; seeds: number }

class ScriptedRandomness implements Randomness {
  tick = 0
  private pickIndex = 0
  private streamIndex = 0

  constructor(
    private readonly nodeId: Sha,
    private readonly scriptTick: number,
    private readonly script?: Script,
  ) {}

  pick(_site: PickSite, _pos: Pos, weights: readonly number[]): number {
    const pick = this.tick === this.scriptTick ? this.script?.picks[this.pickIndex++] : undefined
    if (pick === undefined) throw new RandomCut(this.tick, { kind: "pick", weights })
    return pick
  }

  sample() {
    const script = this.tick === this.scriptTick ? this.script : undefined
    if (!script || script.sample === null) throw new RandomCut(this.tick, { kind: "sample" })
    const { sample, samples } = script
    const hash = sha256(canonicalJson([this.nodeId, sample, this.streamIndex++]))
    return Object.assign(new CheckedRandom(BigInt(`0x${hash.slice(0, 16)}`)), {
      sample,
      samples,
    })
  }
}

class SeededRandomness implements Randomness {
  private drawIndex = 0
  private tickHash: Sha = ""

  constructor(private readonly choice: Seed) {}

  startTick(tickHash: Sha) {
    this.tickHash = tickHash
    this.drawIndex = 0
  }

  private stream() {
    const hash = sha256(canonicalJson([this.choice.seed, this.tickHash, this.drawIndex++]))
    return new CheckedRandom(BigInt(`0x${hash.slice(0, 16)}`))
  }

  pick(_site: PickSite, _pos: Pos, weights: readonly number[]): number {
    const draw = this.stream().nextDouble()
    let cumulative = 0
    for (const [outcome, weight] of weights.entries()) {
      cumulative += weight
      if (draw < cumulative) return outcome
    }
    // Floating-point weights can add up to just below one.
    return weights.length - 1
  }

  sample() {
    const { seed, seeds } = this.choice
    return Object.assign(this.stream(), { sample: seed, samples: seeds })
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

function visitDifferences(
  a: unknown,
  b: unknown,
  visit: (path: string, a: unknown, b: unknown) => boolean,
  path = "",
): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const row: unknown = a[i]
      const pos: unknown = Array.isArray(row) ? row[0] : undefined
      const segment =
        Array.isArray(pos) && pos.length === 3 && pos.every((c) => typeof c === "number")
          ? `(${pos.join(",")})`
          : `[${i}]`
      if (!visitDifferences(row, b[i], visit, `${path}${segment}`)) return false
    }
    return a.length === b.length || visit(path ? `${path}.length` : "length", a.length, b.length)
  }
  if (isRecord(a) && isRecord(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].toSorted()) {
      if (!visitDifferences(a[key], b[key], visit, path ? `${path}.${key}` : key)) return false
    }
    return true
  }
  return visit(path || "/", a, b)
}

const formatDifference = (path: string, a: unknown, b: unknown) =>
  `${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`

/** Differing leaves of canonical records, in traversal order. */
export function differences(a: unknown, b: unknown, limit: number): string[] {
  const result: string[] = []
  if (limit > 0) {
    visitDifferences(a, b, (path, before, after) => {
      result.push(formatDifference(path, before, after))
      return result.length < limit
    })
  }
  return result
}

export function firstDifference(a: unknown, b: unknown): string | null {
  return differences(a, b, 1)[0] ?? null
}

const dropHint = (world: World) =>
  world.gamerules.doTileDrops && world.record().entities?.some((e) => e.kind === "item")
    ? {
        hint: "item entities are still moving; set gamerules.doTileDrops to false if they come from broken blocks",
      }
    : {}

function changing(finalText: string, recent: readonly string[], tick: number): string[] {
  const final: unknown = JSON.parse(finalText)
  let shared: Map<string, string> | undefined
  for (let age = 1; age <= recent.length; age++) {
    // The ring contains each of these ticks, starting with the immediately preceding tick.
    const previous: unknown = JSON.parse(recent[(tick - age) % recent.length]!)
    const next = new Map<string, string>()
    visitDifferences(final, previous, (path, a, b) => {
      const first = shared ? shared.get(path) : formatDifference(path, a, b)
      if (first !== undefined) next.set(path, first)
      return true
    })
    if (next.size === 0) return []
    shared = next
  }
  return shared ? [...shared.values()].slice(0, 16) : []
}

const edgePolicy = (e: EdgeDecl) => ({ ticks: e.ticks, to: e.to })

/** Policy of a label for merge checks; the JSON pointer is provenance, not policy. */
function policy(decl: GraphDecl): string {
  if (decl.kind === "root") {
    return canonicalJson({
      on: Object.fromEntries([...decl.on].map(([k, e]) => [k, edgePolicy(e)])),
    })
  }
  if (decl.kind === "next") return canonicalJson({ next: edgePolicy(decl.next) })
  if (decl.kind === "random" || decl.kind === "fork") return canonicalJson({ random: true })
  return canonicalJson({ stop: true })
}

const branchEnd = (end: RunEnd): Branch["end"] =>
  end.kind === "quiet" || end.kind === "random" ? end.kind : "fixed"

const checkGeneratedLabel = (label: string, pointer: string) => {
  if (!NODE_LABEL.test(label)) {
    throw new SimError(
      "E_INTERACTION_SCHEMA",
      `generated label "${label}" exceeds 128 characters`,
      { pointer },
    )
  }
}

/** Compiles the reachable graph, including missing quiet edges at explored roots. */
export function buildGraph(ctx: SimContext, sidecar: GraphSidecar, cold: World): Graph {
  const nodes = new Map<Sha, GraphNode>()
  const labelToNode = new Map<string, Sha>()
  const edges: GraphEdge[] = []
  let graphGt = 0
  const explore = sidecar.explore
  const random = sidecar.random
  const exploredRoot: NodeDecl = { kind: "root", on: new Map() }
  const quietNodes = new Set<Sha>()

  const addNode = (
    label: string,
    id: Sha,
    record: CheckpointRecord,
    text: string,
    decl: GraphDecl,
    cells?: Change[],
  ) => {
    if (nodes.size >= GRAPH_LIMITS.nodes) {
      const rejected: unknown = JSON.parse(text)
      let nearest: string | undefined
      let count = Infinity
      let paths: string[] = []
      for (const existing of nodes.values()) {
        const diff = differences(JSON.parse(existing.text), rejected, count)
        if (diff.length < count) {
          nearest = existing.labels[0]
          count = diff.length
          paths = diff.slice(0, 16)
        }
      }
      throw new SimError("E_GRAPH_NODE_LIMIT", "too many nodes", {
        completed: nodes.size,
        limit: GRAPH_LIMITS.nodes,
        nearest,
        differences: paths,
      })
    }
    nodes.set(id, {
      id,
      record,
      text,
      labels: [label],
      decl,
      cells: cells ?? World.restore(ctx, record).displayCells(),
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
    choice?: Script | Seed,
    randomTick?: Pos,
  ): TrackRun => {
    const seed = choice && "seed" in choice ? choice : undefined
    const script = choice && "picks" in choice ? choice : undefined
    const scriptTick = action === null ? 1 : 0
    const simulate = (end: EndCondition): TrackRun => {
      const randomness = seed
        ? new SeededRandomness(seed)
        : new ScriptedRandomness(source.id, scriptTick, script)
      const world = World.restore(ctx, source.record, randomness)
      if (action && randomness instanceof SeededRandomness) randomness.startTick(source.id)
      const entry = world.entry(action, seed)
      const core: Core = { entryFrame: entry.core, frames: [] }
      const events: Events = { entryFrame: entry.events, frames: [] }
      const seen = end === "auto" ? new Map<string, number>() : undefined
      const recent: string[] = []
      const finish = (
        outcome: RunEnd,
        record = world.record(),
        text = canonicalJson(checkpointIdentity(record)),
      ): TrackRun => ({
        track: { durationGt: core.frames.length, core, events },
        record,
        text,
        end: outcome,
      })
      while (true) {
        const tick = core.frames.length
        let tickHash: Sha | undefined
        if (typeof end === "number") {
          if (tick === end) return finish({ kind: "ticks" })
        } else if (end === "entry") {
          return finish({ kind: world.isQuiet() ? "quiet" : "fork" })
        } else if (tick !== 0 || action !== null || choice === undefined) {
          if (world.isQuiet()) return finish({ kind: "quiet" })
          if (seen) {
            const record = world.record()
            const text = canonicalJson(checkpointIdentity(record))
            tickHash = sha256(text)
            if (matchIdentity(tickHash, text, pointer)) {
              return finish({ kind: "node" }, record, text)
            }
            const start = seen.get(text)
            if (start !== undefined) {
              const result: RunEnd = seed
                ? { kind: "fork" }
                : { kind: "cycle", period: tick - start }
              return { ...simulate(start), end: result }
            }
            seen.set(text, tick)
            if (tick === GRAPH_LIMITS.edgeGt) {
              throw new SimError("E_EDGE_TICK_LIMIT", "edge runs too long", {
                pointer,
                completed: tick,
                limit: GRAPH_LIMITS.edgeGt,
                changing: changing(text, recent, tick),
                ...dropHint(world),
              })
            }
            recent[tick % 40] = text
          }
        }
        if (core.frames.length >= GRAPH_LIMITS.edgeGt) {
          throw new SimError("E_EDGE_TICK_LIMIT", "edge runs too long", {
            pointer,
            completed: core.frames.length,
            limit: GRAPH_LIMITS.edgeGt,
            ...dropHint(world),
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
        if (randomness instanceof SeededRandomness) {
          randomness.startTick(
            tickHash ??
              (tick === 0 ? source.id : sha256(canonicalJson(checkpointIdentity(world.record())))),
          )
        } else {
          randomness.tick = tick + 1
        }
        const frame = world.step(tick === 0 && randomTick !== undefined ? [randomTick] : [])
        core.frames.push(frame.core)
        events.frames.push(frame.events)
      }
    }
    try {
      return simulate(ticks)
    } catch (error) {
      if (
        !(error instanceof RandomCut) ||
        error.tick === 0 ||
        (error.tick === scriptTick && script)
      ) {
        throw error
      }
      if (!explore) {
        throw new SimError("E_RANDOM_NEEDS_EXPLORE", "random draws require exploration", {
          pointer,
        })
      }
      const completed = error.tick - 1
      return { ...simulate(completed), end: { kind: "random" } }
    }
  }

  const enumerate = (
    node: GraphNode,
    action: ActionInput | null,
    pointer: string,
    samples: number,
    randomTick?: Pos,
  ) => {
    const pending: { script: Script; weight: number }[] = [
      { script: { picks: [], sample: null, samples }, weight: 1 },
    ]
    const outcomes: { script: Script; weight: number; run: TrackRun }[] = []
    for (let next = pending.pop(); next; next = pending.pop()) {
      const { script, weight } = next
      try {
        outcomes.push({
          script,
          weight,
          run: runTrack(node, action, "auto", pointer, script, randomTick),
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
          for (let sample = samples - 1; sample >= 0; sample--) {
            pending.push({
              script: { ...script, sample },
              weight: weight / samples,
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
    if (action.type !== "door") {
      return [{ id: actionId, type: action.type, at: action.at, cutUnpress: action.cutUnpress }]
    }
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
    generated: string,
    pointer: string,
    declared?: EdgeDecl,
  ) => {
    const { record, text, end } = run
    const id = sha256(text)
    if (end.kind === "quiet") quietNodes.add(id)
    if (declared) return bind(declared.to, record, `${pointer}/to`, text, id)
    if (end.kind === "node" || matchIdentity(id, text, pointer)) return id
    checkGeneratedLabel(generated, pointer)
    let decl: GraphDecl = exploredRoot
    if (end.kind === "random") decl = { kind: "random", branches: [] }
    if (end.kind === "fork") decl = { kind: "fork", branches: [] }
    if (end.kind === "cycle") {
      decl = {
        kind: "next",
        next: { ticks: end.period, to: generated, pointer: `/nodes/${generated}/next` },
      }
    }
    addNode(generated, id, record, text, decl)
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
    const ticks = declared?.ticks ?? (random.kind === "seeds" ? "entry" : "auto")
    const generated = `${label}.${actionId ?? "next"}`
    const [action, other] = inputs
    let first: TrackRun
    let second: TrackRun | undefined
    try {
      first = runTrack(node, action, ticks, pointer)
      if (other) second = runTrack(node, other, ticks, pointer)
    } catch (error) {
      if (!(error instanceof RandomCut) || error.tick !== 0) throw error
      if (!action || other) {
        throw new SimError("E_ENGINE_FAULT", "random draw in an entry frame", { pointer })
      }
      if (!explore) {
        throw new SimError("E_RANDOM_NEEDS_EXPLORE", "random draws require exploration", {
          pointer,
        })
      }
      checkGeneratedLabel(generated, pointer)
      const target = sha256(canonicalJson(["entry", node.id, action.id]))
      addNode(
        generated,
        target,
        node.record,
        node.text,
        {
          kind: random.kind === "seeds" ? "fork" : "random",
          branches: [],
          entry: { source: node, action },
        },
        node.cells,
      )
      pushEdge({
        id: edgeId(node.id, actionId),
        source: node.id,
        target,
        actionId,
        end: "random",
        tracks: {
          track: {
            durationGt: 0,
            core: { entryFrame: { delta: [], writes: [], effects: [] }, frames: [] },
            events: { entryFrame: [], frames: [] },
          },
        },
      })
      return
    }
    if (second && (first.text !== second.text || first.end.kind !== second.end.kind)) {
      throw new SimError("E_DOOR_HALF_STATE_MISMATCH", "the two door halves end differently", {
        pointer,
        firstDifference: firstDifference(JSON.parse(first.text), JSON.parse(second.text)),
      })
    }
    const target = resolveTarget(first, generated, pointer, declared)
    pushEdge({
      id: edgeId(node.id, actionId),
      source: node.id,
      target,
      actionId,
      end: branchEnd(first.end),
      tracks: second ? { lower: first.track, upper: second.track } : { track: first.track },
    })
  }

  const runChoices = (
    node: GraphNode,
    branches: WeightedBranch[],
    candidates?: readonly RandomTickCandidate[],
    entry?: EntryChoice,
  ) => {
    const label = node.labels[0]!
    const pointer = `/nodes/${label}`
    const source = entry?.source ?? node
    const action = entry?.action ?? null
    const sameTrack = new Map<string, WeightedBranch>()
    const total = candidates?.reduce((sum, { chance }) => sum + chance, 0) ?? 0
    for (const candidate of candidates ?? [null]) {
      const rate = candidate ? candidate.chance / total : 1
      const addChoice = (run: TrackRun, choice: Choice, weight: number, seed?: number) => {
        const generated =
          seed !== undefined && !candidate
            ? `${label}.s${seed}`
            : `${label}.${branches.length}${candidate ? "t" : ""}`
        const target = resolveTarget(run, generated, pointer)
        const key = canonicalJson([target, run.track.core])
        const existing = sameTrack.get(key)
        if (existing) {
          existing.weight += weight
          return
        }
        const id = edgeId(node.id, null, action ? [action.id, choice] : choice)
        pushEdge({
          id,
          source: node.id,
          target,
          actionId: null,
          end: branchEnd(run.end),
          tracks: { track: run.track },
        })
        const branch = { branch: id, weight }
        branches.push(branch)
        sameTrack.set(key, branch)
      }
      if (random.kind === "seeds") {
        const { seeds } = random
        for (let seed = 0; seed < seeds; seed++) {
          const choice: Choice = candidate
            ? ["randomTick", candidate.pos, "seed", seed]
            : ["seed", seed]
          const run = runTrack(source, action, "auto", pointer, { seed, seeds }, candidate?.pos)
          addChoice(run, choice, rate / seeds, seed)
        }
      } else {
        for (const {
          script: { picks, sample },
          run,
          weight,
        } of enumerate(source, action, pointer, random.samples, candidate?.pos)) {
          const choice: Choice = candidate
            ? ["randomTick", candidate.pos, picks, sample]
            : ["random", picks, sample]
          addChoice(run, choice, rate * weight)
        }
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
    if (decl.kind === "random" || decl.kind === "fork") {
      runChoices(node, decl.branches, undefined, decl.entry)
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
        const totalRate = runChoices(node, branches, candidates)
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
  return { defaultRootId, coldCells: cold.displayCells(), nodes, labelToNode, edges }
}

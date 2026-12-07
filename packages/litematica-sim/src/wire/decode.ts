import {
  arr,
  bool,
  type Check,
  comparePos,
  fail,
  i32,
  int,
  isRecord,
  lit,
  nonNegative,
  nullable,
  obj,
  pattern,
  record,
  str,
  tuple,
} from "./check"
import {
  ACTION_TYPES,
  BLOCK_EVENT_FAILURES,
  type Action,
  type Branch,
  CANONICALIZATION_VERSION,
  type Cell,
  type Change,
  type Core,
  type CoreFrame,
  DIRS,
  type EventId,
  type Events,
  type InteractionManifestV1,
  type ItemStack,
  type LocalOrigin,
  MAX_EDGE_GT,
  type PistonRender,
  type Pos,
  type Snapshot,
  type Track,
  type TraceEvent,
} from "./types"

const pos: Check<Pos> = tuple<Pos>(int(), int(), int())
const dir = lit(...DIRS)
const sha = pattern(/^[0-9a-f]{64}$/, "sha256 hex")
const id = pattern(/^[a-z][a-z0-9-]{0,47}$/, "identifier")
const ref = obj({ sha256: sha, bytes: nonNegative })
const state = nullable(str)
const progress = lit(0, 0.5, 1)
const eventId: Check<EventId> = tuple<EventId>(nonNegative, nonNegative)
const checkpointOrigin = obj({ origin: lit("checkpoint") })
const localOrigin: Check<LocalOrigin> = (v, p) =>
  Array.isArray(v) ? eventId(v, p) : checkpointOrigin(v, p)

const pistonRender: Check<PistonRender> = obj({
  kind: lit("moving_piston"),
  pushedState: str,
  facing: dir,
  extending: bool,
  source: bool,
  progress,
  lastProgress: progress,
})
const stack: Check<ItemStack | null> = nullable(
  obj({
    id: pattern(/^minecraft:[a-z0-9_]+$/, "item ID"),
    count: int(1, 127),
    tag: nullable(str),
  }),
)
const cell: Check<Cell> = obj({ state }, { renderData: pistonRender })
const change: Check<Change> = obj({ pos, state }, { renderData: pistonRender })

const MOVING_PISTON = "minecraft:moving_piston"

/** Frames and snapshots: positions strictly ascending; b36 cells carry render data, others never. */
function checkCells(cells: Change[], path: string, allowAir: boolean) {
  cells.forEach((c, i) => {
    if (i > 0 && comparePos(cells[i - 1]!.pos, c.pos) >= 0) fail(`${path}/${i}`, "cells not sorted")
    if (!allowAir && c.state === null) fail(`${path}/${i}`, "air in snapshot")
    const moving = c.state !== null && c.state.startsWith(MOVING_PISTON)
    if (moving !== (c.renderData !== undefined)) fail(`${path}/${i}`, "renderData mismatch")
  })
}

const snapshotShape = obj({ version: lit(1), kind: lit("snapshot"), cells: arr(change) })

export function decodeSnapshot(value: unknown): Snapshot {
  const s = snapshotShape(value, "")
  checkCells(s.cells, "/cells", false)
  return s
}

const effect = obj({ type: lit("noteParticle"), pos, note: int(0, 24), sourceEventId: eventId })
const coreFrame: Check<CoreFrame> = obj({ delta: arr(change), effects: arr(effect) })
const coreShape = obj({
  version: lit(1),
  kind: lit("core"),
  entryFrame: coreFrame,
  frames: arr(coreFrame),
})

export function decodeCore(value: unknown, durationGt: number): Core {
  const core = coreShape(value, "")
  if (core.frames.length !== durationGt) fail("/frames", `expected ${durationGt} frames`)
  ;[core.entryFrame, ...core.frames].forEach((f, i) =>
    checkCells(f.delta, `/frame${i}/delta`, true),
  )
  return core
}

// ---- events ----

const scheduledKey = obj({ pos, block: str })
const scheduled = obj({
  pos,
  block: str,
  triggerTick: int(),
  priority: lit(-3, -2, -1, 0, 1, 2, 3),
  subTickOrder: nonNegative,
})
const blockEventKey = obj({ pos, block: str, eventType: i32, data: i32 })
const reject = lit("outside_simulation")
const skip = lit("type_mismatch")
const nc = { sourceBlock: str, updateCore: nullable(pos), neighborPos: pos }
const callSite = lit(
  "state_replaced",
  "set_block_state",
  "rail_power_changed",
  "update_comparators",
  "other",
)
const ncFields = { ...nc, callSite }
const ncTarget = { ...ncFields, directionFromCore: nullable(dir) }
const pp = {
  mode: lit("queued", "direct"),
  updateCore: nullable(pos),
  neighborPos: pos,
  neighborState: state,
  directionFromCore: nullable(dir),
  callbackDirection: dir,
  flags: nullable(nonNegative),
  updateDepth: nullable(int()),
}
const actionType = lit(...ACTION_TYPES)
const half = lit("lower", "upper")
const base = {
  tick: nonNegative,
  seq: nonNegative,
  phase: lit(
    "between_ticks",
    "blockTicks.collect",
    "blockTicks.run",
    "blockEvents",
    "blockEntities",
  ),
  parent: nullable(eventId),
  updateEntryId: nullable(eventId),
  fromEventId: nullable(localOrigin),
  sourcePos: nullable(pos),
  targetPos: nullable(pos),
}

type Spec = [Record<string, Check<unknown>>, Record<string, Check<unknown>>?]
const bodies: Record<string, Spec> = {
  "action.begin": [{ actionId: id, actionType, block: str }, { half }],
  "action.end": [{ actionId: id, result: lit("CONSUME") }],
  "tileTick.query": [{ key: scheduledKey, query: lit("isQueued", "isTicking"), result: bool }],
  "tileTick.enqueue": [{ item: scheduled, delay: int() }],
  "tileTick.duplicate": [{ item: scheduled, delay: int() }],
  "tileTick.reject": [{ item: scheduled, delay: int(), reason: reject }],
  "tileTick.dequeue": [{ item: scheduled }],
  "tileTick.limit": [{ completed: nonNegative, limit: nonNegative }],
  "update.enqueue": [
    {
      entryKind: lit("SixWayEntry", "SimpleEntry", "StatefulEntry", "StateReplacementEntry"),
      parentEntryId: nullable(eventId),
      directionFrame: nullable(dir),
      updateCore: nullable(pos),
      targets: arr(pos),
    },
    { neighborState: state, capturedTargetState: state },
  ],
  "tileTick.execute.begin": [{ item: scheduled, state }],
  "tileTick.execute.end": [{ item: scheduled }],
  "tileTick.skip": [{ item: scheduled, reason: skip, state }],
  "blockEvent.enqueue": [{ key: blockEventKey }],
  "blockEvent.duplicate": [{ key: blockEventKey }],
  "blockEvent.dequeue": [{ key: blockEventKey }],
  "blockEvent.reject": [{ key: blockEventKey, reason: reject }],
  "blockEvent.skip": [{ key: blockEventKey, reason: skip, state }],
  "blockEvent.execute.begin": [{ key: blockEventKey, state }],
  "blockEvent.execute.end": [
    { key: blockEventKey, handled: bool },
    { reason: lit(...BLOCK_EVENT_FAILURES) },
  ],
  "nc.call": [{ ...ncFields, except: nullable(dir) }],
  "nc.dispatch": [ncTarget],
  "nc.respond.begin": [{ ...ncTarget, state }],
  "nc.respond.end": [ncTarget],
  "nc.drop": [{ ...ncTarget, reason: reject }],
  "pp.call": [pp],
  "pp.respond.begin": [{ ...pp, state }],
  "pp.respond.end": [{ ...pp, returned: state }],
  "pp.drop": [{ ...pp, reason: reject }],
  "world.write": [{ before: cell, after: cell, flags: nonNegative }],
  "world.comparatorOutput": [{ before: nonNegative, after: nonNegative }],
  "world.inventory": [{ slot: int(0, 26), before: stack, after: stack }],
  dispense: [{ slot: int(-1, 8) }],
  "ticker.register": [{ list: lit("active", "pending"), replaced: bool, motion: pistonRender }],
  "ticker.remove": [{ reason: lit("replaced", "finish", "landed") }],
  "ticker.skip": [{ reason: lit("invalid_state") }],
  "ticker.execute.begin": [{ motion: pistonRender }],
  "ticker.execute.end": [{ motion: nullable(pistonRender) }],
  "torch.burnout": [{}],
}
const eventChecks = new Map(
  Object.entries(bodies).map(([kind, [req, opt]]) => [
    kind,
    obj({ ...base, ...req, kind: lit(kind) }, opt),
  ]),
)

const traceEvent: Check<TraceEvent> = (v, p) => {
  const kind = isRecord(v) ? v.kind : undefined
  const check = typeof kind === "string" ? eventChecks.get(kind) : undefined
  if (!check) fail(`${p}/kind`, "unknown event kind")
  const event = check(v, p) as TraceEvent
  if (event.kind === "blockEvent.execute.end" && event.handled === "reason" in event) {
    fail(`${p}/reason`, "required only for an unhandled block event")
  }
  if (
    event.kind === "world.write" &&
    event.before.state === event.after.state &&
    JSON.stringify(event.before.renderData) === JSON.stringify(event.after.renderData)
  ) {
    fail(`${p}/after`, "write must change the cell")
  }
  return event
}

const eventsShape = obj({
  version: lit(1),
  kind: lit("events"),
  entryFrame: arr(traceEvent),
  frames: arr(arr(traceEvent)),
})

const key = (e: EventId) => `${e[0]}:${e[1]}`
const before = (a: EventId, b: EventId) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
const isCheckpoint = (o: LocalOrigin): o is { origin: "checkpoint" } => !Array.isArray(o)

/** Kinds whose `parent` must be the owning call, with that call's kind. */
const OWNED_BY: Record<string, string> = {
  "nc.dispatch": "nc.call",
  "nc.respond.begin": "nc.call",
  "nc.respond.end": "nc.call",
  "nc.drop": "nc.call",
  "pp.respond.begin": "pp.call",
  "pp.respond.end": "pp.call",
  "pp.drop": "pp.call",
}
/** Deferred top-level work and the registration kind its `fromEventId` may point to. */
const DEFERRED_FROM: Record<string, string> = {
  "tileTick.dequeue": "tileTick.enqueue",
  "tileTick.execute.begin": "tileTick.enqueue",
  "tileTick.execute.end": "tileTick.enqueue",
  "tileTick.skip": "tileTick.enqueue",
  "blockEvent.dequeue": "blockEvent.enqueue",
  "blockEvent.execute.begin": "blockEvent.enqueue",
  "blockEvent.execute.end": "blockEvent.enqueue",
  "blockEvent.skip": "blockEvent.enqueue",
  "ticker.execute.begin": "ticker.register",
  "ticker.execute.end": "ticker.register",
  "ticker.skip": "ticker.register",
}
const DUPLICATE_OF: Record<string, string> = {
  "tileTick.duplicate": "tileTick.enqueue",
  "blockEvent.duplicate": "blockEvent.enqueue",
}

function family(kind: string): { name: string; begin: boolean } | null {
  if (kind.endsWith(".begin")) return { name: kind.slice(0, -6), begin: true }
  if (kind.endsWith(".end")) return { name: kind.slice(0, -4), begin: false }
  return null
}

export function decodeEvents(value: unknown, durationGt: number): Events {
  const events = eventsShape(value, "")
  if (events.frames.length !== durationGt) fail("/frames", `expected ${durationGt} frames`)
  const seen = new Map<string, TraceEvent>()
  const open: TraceEvent[] = []
  ;[events.entryFrame, ...events.frames].forEach((frame, tick) => {
    frame.forEach((e, seq) => {
      const p = `/frame${tick}/${seq}`
      if (e.tick !== tick || e.seq !== seq) fail(p, "tick/seq out of order")
      const self: EventId = [tick, seq]
      const target = (r: EventId, field: string) => {
        if (!before(r, self)) fail(`${p}/${field}`, "reference must point to an earlier record")
        return seen.get(key(r)) ?? fail(`${p}/${field}`, "dangling reference")
      }
      const parent = e.parent && target(e.parent, "parent")
      if (e.kind === "update.enqueue") {
        if (!e.updateEntryId || key(e.updateEntryId) !== key(self)) {
          fail(`${p}/updateEntryId`, "update.enqueue must reference itself")
        }
        if (e.parentEntryId && target(e.parentEntryId, "parentEntryId").kind !== "update.enqueue") {
          fail(`${p}/parentEntryId`, "expected update.enqueue")
        }
      } else if (
        e.updateEntryId &&
        target(e.updateEntryId, "updateEntryId").kind !== "update.enqueue"
      ) {
        fail(`${p}/updateEntryId`, "expected update.enqueue")
      }
      const owner = OWNED_BY[e.kind]
      if (owner && parent?.kind !== owner) fail(`${p}/parent`, `expected ${owner}`)
      const deferredFrom = DEFERRED_FROM[e.kind]
      const duplicateOf = DUPLICATE_OF[e.kind]
      const from = deferredFrom ?? duplicateOf
      if (deferredFrom && e.parent !== null) fail(`${p}/parent`, "deferred work is top-level")
      if (from) {
        if (!e.fromEventId) fail(`${p}/fromEventId`, "missing origin")
        if (!isCheckpoint(e.fromEventId) && target(e.fromEventId, "fromEventId").kind !== from) {
          fail(`${p}/fromEventId`, `expected ${from}`)
        }
      } else if (e.fromEventId !== null) {
        fail(`${p}/fromEventId`, "unexpected origin")
      }
      const fam = family(e.kind)
      if (fam?.begin) open.push(e)
      else if (fam) {
        const top = open.pop()
        if (!top || family(top.kind)?.name !== fam.name) fail(p, "end without matching begin")
        if (JSON.stringify(top.parent) !== JSON.stringify(e.parent)) {
          fail(`${p}/parent`, "begin/end parents differ")
        }
      }
      seen.set(key(self), e)
    })
    if (open.length > 0) fail(`/frame${tick}`, "unclosed begin at end of frame")
  })
  return events
}

/** Cross-checks a track's core against its sidecar: each particle names its block-event callback. */
export function checkTrackPair(core: Core, events: Events) {
  ;[core.entryFrame, ...core.frames].forEach((frame, tick) => {
    const log = tick === 0 ? events.entryFrame : events.frames[tick - 1]!
    frame.effects.forEach((fx, i) => {
      const source = fx.sourceEventId[0] === tick ? log[fx.sourceEventId[1]] : undefined
      if (source?.kind !== "blockEvent.execute.begin" || comparePos(source.key.pos, fx.pos) !== 0) {
        fail(`/frame${tick}/effects/${i}`, "sourceEventId does not name a block event callback")
      }
    })
  })
}

// ---- manifest ----

const track: Check<Track> = obj({ durationGt: int(0, MAX_EDGE_GT), core: ref, events: ref })
const branch: Check<Branch> = (v, p) => {
  const fields = {
    sourceNodeId: sha,
    targetNodeId: sha,
    end: lit("quiet", "fixed"),
  }
  const opt = { maxLaps: int(1, 16) }
  if (isRecord(v) && "doorTracks" in v) {
    return obj({ ...fields, doorTracks: obj({ lower: track, upper: track }) }, opt)(v, p)
  }
  return obj({ ...fields, track }, opt)(v, p)
}
const action: Check<Action> = (v, p) =>
  isRecord(v) && v.type === "door"
    ? obj({ type: lit("door"), at: pos }, { half })(v, p)
    : obj({ type: lit("button", "lever", "note_block", "fence_gate"), at: pos })(v, p)
const snapshotRef = (v: unknown, p: string) =>
  isRecord(v) && v.kind === "litematic"
    ? obj({ kind: lit("litematic") })(v, p)
    : obj({ kind: lit("snapshot"), object: ref })(v, p)
const node = (v: unknown, p: string) => {
  if (isRecord(v) && "on" in v) return obj({ snapshot: snapshotRef, on: record(id, sha) })(v, p)
  if (isRecord(v) && "next" in v) return obj({ snapshot: snapshotRef, next: sha })(v, p)
  return obj({ snapshot: snapshotRef, stop: lit(true) })(v, p)
}
const registryName = pattern(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/, "block registry ID")
const manifestShape = obj({
  version: lit(1),
  canonicalizationVersion: lit(CANONICALIZATION_VERSION),
  clockProfile: lit("relative-v1"),
  minecraft: lit("1.20.1"),
  ruleset: str,
  engineVersion: str,
  blueprint: obj({ sha256: sha, bytes: nonNegative, format: lit("litematic") }),
  placementOffset: pos,
  blockIndexes: record(registryName, arr(pos)),
  bounds: obj({ min: pos, max: pos }),
  defaultRootNodeId: sha,
  actions: record(id, action),
  nodes: record(sha, node),
  branches: record(sha, branch),
})

function trackDurations(b: Branch): number[] {
  return "track" in b
    ? [b.track.durationGt]
    : [b.doorTracks.lower.durationGt, b.doorTracks.upper.durationGt]
}

export function decodeManifest(value: unknown): InteractionManifestV1 {
  const m = manifestShape(value, "") as InteractionManifestV1
  const { min, max } = m.bounds
  if (min.some((c, i) => c > max[i]!)) fail("/bounds", "min exceeds max")
  const indexed = new Set<string>()
  for (const [type, positions] of Object.entries(m.blockIndexes)) {
    const path = `/blockIndexes/${type}`
    if (!positions.length) fail(path, "empty block index")
    if (
      type === "minecraft:air" ||
      type === "minecraft:cave_air" ||
      type === "minecraft:void_air"
    ) {
      fail(path, "air cannot be indexed")
    }
    for (const [i, position] of positions.entries()) {
      const at = position.join()
      if (indexed.has(at)) fail(`${path}/${i}`, "position indexed more than once")
      indexed.add(at)
    }
  }
  const root = m.nodes[m.defaultRootNodeId]
  if (!root || !("on" in root)) fail("/defaultRootNodeId", "must name a root node")
  const used = new Set<string>()
  const claim = (branchId: string, nodeId: string, actionId: string | null, p: string) => {
    const b = m.branches[branchId] ?? fail(p, "unknown branch")
    if (used.has(branchId)) fail(p, "branch referenced twice")
    used.add(branchId)
    if (b.sourceNodeId !== nodeId) fail(p, "branch source does not match node")
    if (!m.nodes[b.targetNodeId]) fail(`/branches/${branchId}/targetNodeId`, "unknown node")
    const act = actionId === null ? null : m.actions[actionId]
    const door = act?.type === "door" && act.half === undefined
    if (door !== "doorTracks" in b) {
      fail(`/branches/${branchId}`, "doorTracks only for unqualified doors")
    }
    const durations = trackDurations(b)
    if (b.end === "fixed") {
      if (durations.some((d) => d < 1)) fail(`/branches/${branchId}`, "fixed track needs >= 1 gt")
      if (durations.some((d) => d !== durations[0])) {
        fail(`/branches/${branchId}`, "door tracks differ in length")
      }
    }
    if (actionId === null && b.end !== "fixed") {
      fail(`/branches/${branchId}/end`, "automatic edge must be fixed")
    }
  }
  for (const [nodeId, n] of Object.entries(m.nodes)) {
    const p = `/nodes/${nodeId}`
    if ("on" in n) {
      const entries = Object.entries(n.on)
      if (entries.length === 0) fail(`${p}/on`, "root without actions")
      for (const [actionId, branchId] of entries) {
        if (!m.actions[actionId]) fail(`${p}/on/${actionId}`, "unknown action")
        claim(branchId, nodeId, actionId, `${p}/on/${actionId}`)
      }
    } else if ("next" in n) {
      claim(n.next, nodeId, null, `${p}/next`)
    }
  }
  for (const branchId of Object.keys(m.branches)) {
    if (!used.has(branchId)) fail(`/branches/${branchId}`, "unreferenced branch")
  }
  return m
}

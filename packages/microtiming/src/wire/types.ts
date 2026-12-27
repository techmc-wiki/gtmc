// Published artifact schema, shared with anything that consumes a publication;
// keep this module free of Node APIs and engine imports.

import type { EntityKind, EntitySnapshot, Vec3 } from "../entity/types"

export type Pos = [number, number, number]
export type Dir = "west" | "east" | "down" | "up" | "north" | "south"
export type Sha = string
export type Ref = { sha256: Sha; bytes: number }
export type ActionType = "button" | "lever" | "note_block" | "door" | "fence_gate" | "trapdoor"
export type DoorHalf = "lower" | "upper"
/** Registry ID plus sorted full properties, e.g. `minecraft:lever[face=floor,...]`; `null` is air. */
export type State = string | null
export type Progress = 0 | 0.5 | 1
export type PistonRender = {
  kind: "moving_piston"
  pushedState: string
  facing: Dir
  extending: boolean
  source: boolean
  progress: Progress
  lastProgress: Progress
}
export type ItemStack = { readonly id: string; readonly count: number; readonly tag: string | null }
export type Cell = { state: State; renderData?: PistonRender }
export type Change = Cell & { pos: Pos }
export type SnapshotRef = { kind: "snapshot"; object: Ref }
/** A waiting scheduled tick: due tick relative to the node, and its rank among the node's ticks. */
export type SnapshotTick = [
  pos: Pos,
  block: string,
  dueTick: number,
  priority: Priority,
  order: number,
]
export type SnapshotBlockEvent = [pos: Pos, block: string, eventType: number, data: number]
/** A waiting fluid tick: due tick relative to the node, and its rank among the node's fluid ticks. */
export type SnapshotFluidTick = [pos: Pos, fluid: Fluid, dueTick: number, order: number]
/** `snapshot.json`; the queue fields are omitted when empty. */
export type NodeSnapshot = {
  cells: Change[]
  blockTicks?: SnapshotTick[]
  fluidTicks?: SnapshotFluidTick[]
  blockEvents?: SnapshotBlockEvent[]
}
export type GraphTrack = {
  durationGt: number
  /** Author cues resolved onto this run, ordered as declared. */
  presentation?: PresentationAddition[]
}
/** A published track: its payloads are separate content-addressed objects. */
export type Track = GraphTrack & { core: Ref; events: Ref; steps: Ref; view: Ref }
/** One value per playable run of a branch; only two-track door branches have an upper half. */
export type BranchHalves<T> = { lower: T; upper: T | null }
export type LocalizedInline = { readonly en: string; readonly zh: string }
export type CameraCue = { yaw: number; pitch: number; ticks: number }
export type IntroAddition = { camera: CameraCue } | { text: LocalizedInline }
/** `tick`: frame index in the track; `event`: the matched step, null for a tick-only anchor; `writes`: cumulative writes at the anchor. */
export type PresentationAddition = {
  tick: number
  event: EventId | null
  writes: number
} & (
  | { camera: CameraCue }
  | { text: LocalizedInline; ticks: number }
  | { outline: { pos: Pos; color?: string } }
)
/** `end: "random"`: the run stopped at the start of a tick that draws randomness; the target is a random node. */
type BranchOf<T extends GraphTrack> = {
  sourceNodeId: Sha
  targetNodeId: Sha
  end: "quiet" | "fixed" | "random"
} & ({ track: T } | { doorTracks: { lower: T; upper: T } })
export type GraphBranch = BranchOf<GraphTrack>
export type Branch = BranchOf<Track>
export type Action = { at: Pos } & (
  | { type: Exclude<ActionType, "door"> }
  | { type: "door"; half?: DoorHalf }
)
/** Weights of one choice sum to 1. */
export type WeightedBranch = { branch: Sha; weight: number }
/** Random ticks a quiet node offers: after about `waitGt` idle ticks, one weighted branch plays. */
export type RandomTicks = { waitGt: number; branches: WeightedBranch[] }
export type NodePolicy =
  | { on: Record<string, Sha>; randomTicks?: RandomTicks }
  | { next: Sha }
  | { stop: true; randomTicks?: RandomTicks }
  | { random: WeightedBranch[] }
export type ManifestNode = { snapshot: SnapshotRef } & NodePolicy
/** Mentioned non-air blueprint cells, grouped by registry ID; array position + 1 is the index. */
export type BlockIndexes = Record<string, Pos[]>
/** What a player needs to know about a graph, wherever its payloads come from. */
export type GraphManifest = {
  placementOffset: Pos
  blockIndexes: BlockIndexes
  bounds: { min: Pos; max: Pos }
  defaultRootNodeId: Sha
  actions: Record<string, Action>
  nodes: Record<Sha, NodePolicy>
  branches: Record<Sha, GraphBranch>
  /** Shown once at the start of every branch. */
  intro?: IntroAddition[]
}
/** `manifest.json` of a graph: every snapshot and track names its published objects. */
export type InteractionManifest = Omit<GraphManifest, "nodes" | "branches"> & {
  blueprint: Ref & { format: "litematic" }
  nodes: Record<Sha, ManifestNode>
  branches: Record<Sha, Branch>
}

export type LiveManifest = {
  mode: "live"
  blueprint: Ref & { format: "litematic" }
  sidecar: Ref & { format: "json" }
  placementOffset: Pos
  blockIndexes: BlockIndexes
  bounds: { min: Pos; max: Pos }
  cold: SnapshotRef
  actions: Record<string, Action>
}

export type Manifest = InteractionManifest | LiveManifest

export type EventId = [tick: number, seq: number]
export type CheckpointOrigin = { origin: "checkpoint" }
export type LocalOrigin = EventId | CheckpointOrigin
export type Effect = { type: "noteParticle"; pos: Pos; note: number; sourceEventId: EventId }
export type CoreFrame = {
  delta: Change[]
  writes: Change[]
  effects: Effect[]
  entities?: EntitySnapshot[]
}
export type Core = { entryFrame: CoreFrame; frames: CoreFrame[] }
export type Events = { entryFrame: TraceEvent[]; frames: TraceEvent[][] }
/** One causally ordered event, with the cumulative number of block writes before its end. */
export type Step = {
  tick: number
  seq: number
  kind: StepKind
  /** Tick phase the event ran in; a note particle takes its source event's phase. */
  phase: Phase
  /** Registry id of the event's block, or null when no block is attached. */
  block: string | null
  effective: boolean
  pos: Pos | null
  parent: EventId | null
  writes: number
}

export type Phase =
  | "between_ticks"
  | "blockTicks.collect"
  | "blockTicks.run"
  | "fluidTicks.collect"
  | "fluidTicks.run"
  | "randomTicks"
  | "blockEvents"
  | "entities"
  | "blockEntities"
export type Priority = -3 | -2 | -1 | 0 | 1 | 2 | 3
export type EventBase = {
  tick: number
  seq: number
  phase: Phase
  parent: EventId | null
  updateEntryId: EventId | null
  fromEventId: LocalOrigin | null
  sourcePos: Pos | null
  targetPos: Pos | null
}
export type ScheduledKey = { pos: Pos; block: string }
export type Scheduled = ScheduledKey & {
  triggerTick: number
  priority: Priority
  subTickOrder: number
}
/** Exact fluid of a fluid tick: still water (level 8, not falling) or any flowing/falling water. */
export type Fluid = "minecraft:water" | "minecraft:flowing_water"
/** Water never schedules with a priority, so fluid ticks order by `(triggerTick, subTickOrder)`. */
export type ScheduledFluid = { pos: Pos; fluid: Fluid; triggerTick: number; subTickOrder: number }
export type BlockEventKey = { pos: Pos; block: string; eventType: number; data: number }
export const BLOCK_EVENT_FAILURES = [
  "extend_unpowered",
  "retract_powered",
  "push_failed",
  "missing_custom_sound",
  "no_handler",
] as const
export type BlockEventFailure = (typeof BLOCK_EVENT_FAILURES)[number]
export type Reject = "outside_simulation"
export type Skip = "type_mismatch"
/** `transfer.begin`: `push` hopper to facing, `pull` hopper from above, `insert` dropper to facing. */
export type TransferMode = "push" | "pull" | "insert"
/** Enumerated vanilla draws: every outcome becomes its own branch. */
export type PickSite = "dispenseSlot" | "composter" | "boneMeal" | "entityInventory" | "loot"
/** Draw sequences too long to enumerate; a fixed number of seeded samples become branches. */
export type SampleSite = "tree" | "dispenseItem" | "pushOut" | "tntPrime" | "drop" | "explosion"
export type NcCallSite =
  | "state_replaced"
  | "set_block_state"
  | "rail_power_changed"
  | "update_comparators"
  | "other"
export type Nc = {
  sourceBlock: string
  updateCore: Pos | null
  neighborPos: Pos
  callSite: NcCallSite
}
export type NcTarget = Nc & { directionFromCore: Dir | null }
export type Pp = {
  mode: "queued" | "direct"
  updateCore: Pos | null
  neighborPos: Pos
  neighborState: State
  directionFromCore: Dir | null
  callbackDirection: Dir
  flags: number | null
  updateDepth: number | null
}
export type UpdateEntryKind =
  | "SixWayEntry"
  | "SimpleEntry"
  | "StatefulEntry"
  | "StateReplacementEntry"
export type UpdateRegistration = {
  entryKind: UpdateEntryKind
  parentEntryId: EventId | null
  directionFrame: Dir | null
  updateCore: Pos | null
  targets: Pos[]
  neighborState?: State
  capturedTargetState?: State
}
export type TraceEventBody =
  | {
      kind: "action.begin"
      actionId: string
      actionType: ActionType
      block: string
      half?: DoorHalf
    }
  | { kind: "action.end"; actionId: string; result: "CONSUME" }
  | { kind: "bot.use.begin"; bot: string; state: State }
  | { kind: "bot.use.end"; bot: string }
  | { kind: "tileTick.query"; key: ScheduledKey; query: "isQueued" | "isTicking"; result: boolean }
  | { kind: "tileTick.enqueue" | "tileTick.duplicate"; item: Scheduled; delay: number }
  | { kind: "tileTick.reject"; item: Scheduled; delay: number; reason: Reject }
  | { kind: "tileTick.dequeue"; item: Scheduled }
  | { kind: "tileTick.limit"; completed: number; limit: number }
  | ({ kind: "update.enqueue" } & UpdateRegistration)
  | { kind: "tileTick.execute.begin"; item: Scheduled; state: State }
  | { kind: "tileTick.execute.end"; item: Scheduled }
  | { kind: "tileTick.skip"; item: Scheduled; reason: Skip; state: State }
  /** A `cutUnpress` button's release tick, dropped once nothing else is pending. */
  | { kind: "tileTick.cut"; item: Scheduled }
  | { kind: "fluidTick.enqueue" | "fluidTick.duplicate"; item: ScheduledFluid; delay: number }
  | { kind: "fluidTick.reject"; item: ScheduledFluid; delay: number; reason: Reject }
  | { kind: "fluidTick.dequeue"; item: ScheduledFluid }
  | { kind: "fluidTick.limit"; completed: number; limit: number }
  | { kind: "fluidTick.execute.begin"; item: ScheduledFluid; state: State }
  | { kind: "fluidTick.execute.end"; item: ScheduledFluid }
  | { kind: "fluidTick.skip"; item: ScheduledFluid; reason: Skip; state: State }
  | {
      kind: "blockEvent.enqueue" | "blockEvent.duplicate" | "blockEvent.dequeue"
      key: BlockEventKey
    }
  | { kind: "blockEvent.reject"; key: BlockEventKey; reason: Reject }
  | { kind: "blockEvent.skip"; key: BlockEventKey; reason: Skip; state: State }
  | { kind: "blockEvent.execute.begin"; key: BlockEventKey; state: State }
  | ({ kind: "blockEvent.execute.end"; key: BlockEventKey } & (
      | { handled: true }
      | { handled: false; reason: BlockEventFailure }
    ))
  | ({ kind: "nc.call"; except: Dir | null } & Nc)
  | ({ kind: "nc.dispatch" } & NcTarget)
  | ({ kind: "nc.respond.begin"; state: State } & NcTarget)
  | ({ kind: "nc.respond.end" } & NcTarget)
  | ({ kind: "nc.drop"; reason: Reject } & NcTarget)
  | ({ kind: "pp.call" } & Pp)
  | ({ kind: "pp.respond.begin"; state: State } & Pp)
  | ({ kind: "pp.respond.end"; returned: State } & Pp)
  | ({ kind: "pp.drop"; reason: Reject } & Pp)
  | { kind: "world.write"; before: Cell; after: Cell; flags: number }
  | { kind: "world.comparatorOutput"; before: number; after: number }
  | { kind: "world.inventory"; slot: number; before: ItemStack | null; after: ItemStack | null }
  | { kind: "dispense"; slot: number }
  | {
      kind: "ticker.register"
      list: "active" | "pending"
      replaced: boolean
      motion: PistonRender
    }
  | { kind: "ticker.remove"; reason: "replaced" | "finish" | "landed" }
  | { kind: "ticker.skip"; reason: "invalid_state" }
  /** `motion` is null for hopper and furnace tickers. */
  | { kind: "ticker.execute.begin"; motion: PistonRender | null }
  | { kind: "ticker.execute.end"; motion: PistonRender | null }
  | { kind: "torch.burnout" }
  | { kind: "transfer.begin"; mode: TransferMode }
  | { kind: "transfer.end"; moved: ItemStack | null }
  | { kind: "explosion.begin"; origin: Vec3; power: number }
  | { kind: "explosion.end" }
  | { kind: "entity.spawn"; entityKind: EntityKind; item?: ItemStack }
  | { kind: "entity.remove" }
  | { kind: "entity.merge"; count: number }
  | { kind: "random.pick"; site: PickSite; weights: number[]; outcome: number }
  | { kind: "random.sample"; site: SampleSite; sample: number; samples: number }
  | { kind: "random.seed"; seed: number; seeds: number }
  | { kind: "randomTick.begin"; state: State }
  | { kind: "randomTick.end" }
  /** Carpet `hopperCounters`: the counter total is logged, never part of the world state. */
  | { kind: "counter.add"; color: string; item: ItemStack }
export type TraceEvent = EventBase & TraceEventBody
export type TraceEventKind = TraceEvent["kind"]
export type StepKind = TraceEventKind | "noteParticle"
export const STEP_KINDS = {
  "action.begin": true,
  "action.end": true,
  "bot.use.begin": true,
  "bot.use.end": true,
  "tileTick.query": true,
  "tileTick.enqueue": true,
  "tileTick.duplicate": true,
  "tileTick.reject": true,
  "tileTick.dequeue": true,
  "tileTick.limit": true,
  "update.enqueue": true,
  "tileTick.execute.begin": true,
  "tileTick.execute.end": true,
  "tileTick.skip": true,
  "tileTick.cut": true,
  "fluidTick.enqueue": true,
  "fluidTick.duplicate": true,
  "fluidTick.reject": true,
  "fluidTick.dequeue": true,
  "fluidTick.limit": true,
  "fluidTick.execute.begin": true,
  "fluidTick.execute.end": true,
  "fluidTick.skip": true,
  "blockEvent.enqueue": true,
  "blockEvent.duplicate": true,
  "blockEvent.dequeue": true,
  "blockEvent.reject": true,
  "blockEvent.skip": true,
  "blockEvent.execute.begin": true,
  "blockEvent.execute.end": true,
  "nc.call": true,
  "nc.dispatch": true,
  "nc.respond.begin": true,
  "nc.respond.end": true,
  "nc.drop": true,
  "pp.call": true,
  "pp.respond.begin": true,
  "pp.respond.end": true,
  "pp.drop": true,
  "world.write": true,
  "world.comparatorOutput": true,
  "world.inventory": true,
  dispense: true,
  "ticker.register": true,
  "ticker.remove": true,
  "ticker.skip": true,
  "ticker.execute.begin": true,
  "ticker.execute.end": true,
  "torch.burnout": true,
  "transfer.begin": true,
  "transfer.end": true,
  "explosion.begin": true,
  "explosion.end": true,
  "entity.spawn": true,
  "entity.remove": true,
  "entity.merge": true,
  "random.pick": true,
  "random.sample": true,
  "random.seed": true,
  "randomTick.begin": true,
  "randomTick.end": true,
  "counter.add": true,
  noteParticle: true,
} as const satisfies Record<StepKind, true>

export const DIRS: readonly Dir[] = ["west", "east", "down", "up", "north", "south"]
export const ACTION_TYPES: readonly ActionType[] = [
  "button",
  "lever",
  "note_block",
  "door",
  "fence_gate",
  "trapdoor",
]
export const isActionType = (v: unknown): v is ActionType =>
  typeof v === "string" && ACTION_TYPES.some((type) => type === v)
export const ACTION_ID = /^[a-z][a-z0-9-]{0,47}$/
export const NODE_LABEL = /^[a-z][a-z0-9.-]{0,127}$/
export const MAX_EDGE_GT = 1200

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** Lexicographic `(x, y, z)` comparison used by snapshots and deltas. */
export function comparePos(a: readonly number[], b: readonly number[]): number {
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!
}

import { useTick } from "../entity/bot"
import { dropStacks } from "../entity/drop"
import { pistonCollisionBoxes, pushPistonEntities } from "../entity/piston-push"
import { entityPosition, EntityStore } from "../entity/store"
import { tickEntity } from "../entity/tick"
import type {
  BotSpec,
  BotState,
  Box,
  EntityKind,
  EntityState,
  FluidState,
  NewEntity,
  Vec3,
} from "../entity/types"
import { SimError } from "../errors"
import { faceBit, MaterialField, MaterialFlag } from "../rules/materials"
import { HORIZONTAL } from "../rules/redstone"
import {
  AIR,
  type BlockType,
  type CarpetRules,
  CARPET_RULES,
  FaceSupport,
  type FurnaceTimer,
  DEFAULT_GAME_RULES,
  type GameRules,
  type HopperTimer,
  type Inventory,
  type JavaRandom,
  type PistonMotion,
  type Ruleset,
  type RuleWorld,
  type StateId,
  type StateTable,
} from "../rules/registry"
import { fluidOf, waterTick } from "../rules/water"
import {
  type ActionType,
  type BlockEventKey,
  type Cell,
  type Change,
  comparePos,
  type CoreFrame,
  type Dir,
  type DoorHalf,
  type Effect,
  type EventId,
  type Fluid,
  type ItemStack,
  type LocalOrigin,
  type NcCallSite,
  type PickSite,
  type Pos,
  type PistonRender,
  type Pp,
  type Priority,
  type SampleSite,
  type Scheduled,
  type ScheduledFluid,
  type SnapshotBlockEvent,
  type SnapshotFluidTick,
  type SnapshotTick,
  type TraceEvent,
  type TransferMode,
} from "../wire"
import { NC_ORDER, offset, OPPOSITE, PP_ORDER } from "./geometry"
import { Recorder } from "./recorder"
import { ScheduledQueue, type ScheduledTick } from "./scheduler"

/** Fluid queue `type` index; `FLUIDS[index]` maps back. */
const FLUIDS = ["minecraft:water", "minecraft:flowing_water"] as const satisfies readonly Fluid[]

/** `Block` flag bits. */
export const NOTIFY_NEIGHBORS = 1
export const NOTIFY_LISTENERS = 2
export const NOTIFY_ALL = 3
export const NO_REDRAW = 4
export const FORCE_STATE = 16
export const SKIP_DROPS = 32
export const MOVED = 64

/** `World#setBlockState` default PP depth. */
const DEFAULT_UPDATE_DEPTH = 512
/** `WorldTickScheduler#tick` batch size per scheduler per tick. */
const TICK_BATCH = 65_536
/** `max-chained-neighbor-updates` default. */
const VANILLA_CHAIN_LIMIT = 1_000_000
/** Build fallback: work items per frame, mainly to stop runaway block events or updates. */
export const FRAME_WORK_LIMIT = 32_768

export interface SimContext {
  readonly ruleset: Ruleset
  readonly states: StateTable
  readonly bounds: { readonly min: Pos; readonly max: Pos }
  readonly placementOffset: Pos
  /** Absent means vanilla (every rule off). */
  readonly carpet?: CarpetRules
  readonly gamerules?: GameRules
  /** Work items allowed per frame; absent means `FRAME_WORK_LIMIT`. */
  readonly frameWorkLimit?: number
  /** `RuleWorld.lightLevel`; absent means 15. */
  readonly lightLevel?: number
  /** Live sessions track despawn time; graph checkpoints retain only periodic item state. */
  readonly trackItemAge?: boolean
  /** Resolved `Sidecar.bots` in declaration order; absent means none. */
  readonly bots?: readonly BotSpec[]
}

/**
 * Outcome source for a run's draws. The graph builder's implementation may throw to abandon the
 * run (a draw it has not scripted); the world is then discarded.
 */
export interface Randomness {
  pick(site: PickSite, pos: Pos, weights: readonly number[]): number
  /** The stream plus which of `samples` seeded samples it is (logged by `random.sample`). */
  sample(
    site: SampleSite,
    pos: Pos,
  ): JavaRandom & { readonly sample: number; readonly samples: number }
}

/** A cell that can take a world-changing random tick, with its per-tick probability at the current `randomTickSpeed`. */
export interface RandomTickCandidate {
  readonly pos: Pos
  readonly chance: number
}

export interface ActionInput {
  readonly id: string
  readonly type: ActionType
  readonly at: Pos
  readonly half?: DoorHalf
  /** See `ActionDecl.cutUnpress`. */
  readonly cutUnpress?: true
}

export interface Frame {
  readonly core: CoreFrame
  readonly events: TraceEvent[]
}

export interface Checkpoint {
  readonly bytes: Uint8Array
  readonly text: string
}

interface BlockEvent {
  readonly cell: number
  readonly type: BlockType
  readonly eventType: number
  readonly data: number
  readonly origin: LocalOrigin
}

interface EntryMeta {
  /** The entry's own `update.enqueue`. */
  readonly id: EventId
  /** The `nc.call` / `pp.call` this entry belongs to; parent of its dispatches and responses. */
  readonly call: EventId
  readonly sourcePos: Pos | null
}
type Entry = EntryMeta &
  (
    | {
        kind: "six"
        core: Pos
        source: BlockType
        except: Dir | null
        cursor: number
        callSite: NcCallSite
      }
    | {
        kind: "single"
        target: Pos
        source: BlockType
        neighbor: Pos
        callSite: NcCallSite
        captured?: StateId
        /** `StatefulEntry#notify`; `SimpleEntry` always passes `false`. */
        notify: boolean
      }
    | {
        kind: "replace"
        target: Pos
        /** Set for the six-way `updateNeighbors` group, `null` for a single request. */
        core: Pos | null
        neighbor: Pos
        neighborState: StateId
        fromCore: Dir | null
        callback: Dir
        flags: number
        depth: number
      }
  )

/** Behavior data a cell carries beyond its block state. */
export type CellData =
  | null
  | ["comparator", number]
  | ["piston", PistonRecord]
  | ["inventory", Inventory]
  | ["hopper", Inventory, HopperRecord]
  | ["furnace", Inventory, FurnaceTimer]

/** A hopper block entity in a checkpoint; `lastTickTime` is relative to the sampling tick. */
export interface HopperRecord {
  cooldown: number
  lastTickTime: number | null
}

/** A piston block entity in a checkpoint; `savedWorldTime` is relative to the sampling tick. */
export interface PistonRecord {
  pushed: string
  facing: Dir
  extending: boolean
  source: boolean
  progress: 0 | 0.5 | 1
  lastProgress: 0 | 0.5 | 1
  savedWorldTime: number | null
}

/** `WorldChunk.WrappedBlockEntityTickInvoker`; `null` is the empty piston invoker. */
interface TickerSlot {
  readonly cell: number
  list: "active" | "pending"
  binding: PistonMotion | BlockType | null
  origin: LocalOrigin
}

const MOVING_PISTON = "minecraft:moving_piston"
const PISTON_PROGRESS = [0, 0.5, 1] as const

function entityBlockPos(entity: EntityState): Pos {
  const [x, y, z] = entityPosition(entity)
  return [Math.floor(x), Math.floor(y), Math.floor(z)]
}
const VANILLA_CARPET: CarpetRules = {
  [CARPET_RULES[0]]: false,
  [CARPET_RULES[1]]: false,
  [CARPET_RULES[2]]: false,
  [CARPET_RULES[3]]: false,
  [CARPET_RULES[4]]: false,
  [CARPET_RULES[5]]: false,
  [CARPET_RULES[6]]: false,
  [CARPET_RULES[7]]: false,
}

/** Restorable state at a tick boundary, with relative clocks and all block properties. */
export interface CheckpointRecord {
  bounds: { min: Pos; max: Pos }
  placementOffset: Pos
  gameTime: 0
  cells: [Pos, string, CellData][]
  blockTicks: SnapshotTick[]
  fluidTicks: SnapshotFluidTick[]
  /** Both queues are renumbered from 0, so this is the larger queue size. */
  nextSubTickOrder: number
  blockEvents: SnapshotBlockEvent[]
  tickerActive: Pos[]
  tickerPending: Pos[]
  burnout: [Pos, number][]
  entities?: (EntityState | BotState)[]
  entitySections?: number[][]
  nextIdMod4?: number
}

/**
 * The one live world: grid, scheduled ticks, block events and the chained neighbor updater
 * for a single always-loaded logical chunk. Time is local: a restored world starts at 0.
 */
export class World implements RuleWorld {
  readonly states: StateTable
  readonly carpet: CarpetRules
  readonly gamerules: GameRules
  readonly lightLevel: number
  private readonly min: Pos
  private readonly size: Pos
  private readonly grid: Uint32Array
  private gameTime = 0
  private nextSubTickOrder = 0
  private readonly ticks: ScheduledQueue
  private readonly fluidTicks = new ScheduledQueue(FLUIDS.length)
  private ready: ScheduledTick[] = []
  private cutTarget: Pos | undefined
  private blockEvents: BlockEvent[] = []
  private readonly blockEventKeys = new Set<string>()
  private readonly updater = {
    queue: [] as Entry[],
    pending: [] as Entry[],
    depth: 0,
    current: null as { entry: Entry; dir: Dir | null } | null,
  }
  private readonly rec: Recorder
  private readonly touched = new Map<number, string>()
  private writes: Change[] = []
  /** The write precedes registration, which supplies the state to replay. */
  private readonly pendingPistonWrites = new Map<number, Change>()
  private effects: Effect[] = []
  private work = 0
  private readonly workLimit: number
  /** Comparator `OutputSignal`, kept while the cell stays a comparator; absent reads as 0. */
  private readonly outputs = new Map<number, number>()
  /** Copy on write: checkpoints can share immutable inventory versions. */
  private readonly inventories = new Map<number, Inventory>()
  private readonly hopperTimers = new Map<number, HopperTimer>()
  private readonly furnaceTimers = new Map<number, FurnaceTimer>()
  private changed = false
  private settled = false
  /** `RedstoneTorchBlock.BURNOUT_MAP` for this world, oldest first. */
  private burnouts: { pos: Pos; time: number }[] = []
  /** Live `PistonBlockEntity`s by cell; a removed one leaves the map. */
  private readonly pistons = new Map<number, PistonMotion>()
  /** `World#blockEntityTickers` and `pendingBlockEntityTickers`, plus the chunk's slot map. */
  private readonly tickers = {
    active: [] as TickerSlot[],
    pending: [] as TickerSlot[],
    byCell: new Map<number, TickerSlot>(),
    iterating: false,
  }
  private inBlockTick = false
  private readonly entities = new EntityStore()
  private entitiesSettled = true

  constructor(
    readonly ctx: SimContext,
    private readonly randomness?: Randomness,
    options?: { trace?: boolean },
  ) {
    this.rec = new Recorder(options?.trace ?? true)
    this.states = ctx.states
    this.carpet = ctx.carpet ?? VANILLA_CARPET
    this.gamerules = ctx.gamerules ?? DEFAULT_GAME_RULES
    this.lightLevel = ctx.lightLevel ?? 15
    this.workLimit = ctx.frameWorkLimit ?? FRAME_WORK_LIMIT
    this.min = ctx.bounds.min
    this.size = ctx.bounds.max.map((c, a) => c - this.min[a]! + 1) as Pos
    this.grid = new Uint32Array(this.size[0] * this.size[1] * this.size[2])
    this.ticks = new ScheduledQueue(ctx.ruleset.typeCount)
  }

  // ---- coordinates ----

  cellOf(p: Pos): number {
    const x = p[0] - this.min[0]
    const y = p[1] - this.min[1]
    const z = p[2] - this.min[2]
    const [sx, sy, sz] = this.size
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return -1
    return (y * sz + z) * sx + x
  }

  posOf(cell: number): Pos {
    const [sx, , sz] = this.size
    const x = cell % sx
    const z = Math.floor(cell / sx) % sz
    const y = Math.floor(cell / (sx * sz))
    return [x + this.min[0], y + this.min[1], z + this.min[2]]
  }

  /** The virtual floor: one layer under the domain, horizontally inside it. */
  private isFloor(p: Pos): boolean {
    return (
      p[1] === this.min[1] - 1 &&
      p[0] >= this.min[0] &&
      p[0] < this.min[0] + this.size[0] &&
      p[2] >= this.min[2] &&
      p[2] < this.min[2] + this.size[2]
    )
  }

  // ---- RuleWorld: reads ----

  getState(p: Pos): StateId {
    const cell = this.cellOf(p)
    return cell < 0 ? AIR : this.grid[cell]!
  }

  isSideSolidFullSquare(p: Pos, face: Dir, state?: StateId): boolean {
    return this.supportsFace(p, face, MaterialField.fullFaces, FaceSupport.full, state)
  }

  isCollisionFaceFullSquare(p: Pos, face: Dir): boolean {
    if (this.isFloor(p)) return face === "up"
    const { type, material } = this.states.get(this.getState(p))
    if (type.id !== MOVING_PISTON) {
      return (material[MaterialField.collisionFullFaces] & faceBit[face]) !== 0
    }

    const axis = face === "west" || face === "east" ? 0 : face === "down" || face === "up" ? 1 : 2
    const positive = face === "east" || face === "up" || face === "south"
    const slice = p[axis] + (positive ? 1 - 1e-7 : 1e-7)
    const u = axis === 0 ? 1 : 0
    const v = axis === 2 ? 1 : 2
    // VoxelShape#getFace slices just inside the block. Piston grid cells are disjoint.
    let area = 0
    for (const box of this.collisionBoxes(p, null)) {
      if (box[axis] > slice || box[axis + 3]! <= slice) continue
      const maxU = box[u + 3]!
      const maxV = box[v + 3]!
      if (box[u] < p[u] || box[v] < p[v] || maxU > p[u] + 1 || maxV > p[v] + 1) return false
      area += (maxU - box[u]) * (maxV - box[v])
    }
    return area === 1
  }

  isSolid(p: Pos): boolean {
    if (this.isFloor(p)) return true
    return (
      (this.states.get(this.getState(p)).material[MaterialField.flags] & MaterialFlag.solid) !== 0
    )
  }

  sideCoversSmallSquare(p: Pos, face: Dir): boolean {
    return this.supportsFace(p, face, MaterialField.centerFaces, FaceSupport.center)
  }

  hasTopRim(p: Pos): boolean {
    return this.supportsFace(p, "up", MaterialField.rigidFaces, FaceSupport.rigid)
  }

  private supportsFace(
    p: Pos,
    face: Dir,
    field: 1 | 2 | 3,
    support: number,
    state = this.getState(p),
  ): boolean {
    if (this.isFloor(p)) return face === "up"
    const { type, material } = this.states.get(state)
    const dynamic = type.behavior.sideShape
    return Boolean(
      dynamic ? dynamic(this, p, state, face) & support : material[field] & faceBit[face],
    )
  }

  getTime(): number {
    return this.gameTime
  }

  isInBlockTick(): boolean {
    return this.inBlockTick
  }

  getPiston(p: Pos): Readonly<PistonMotion> | null {
    return this.pistons.get(this.cellOf(p)) ?? null
  }

  entitiesInBox(box: Box, kinds: readonly EntityKind[]): EntityState[] {
    return this.entities.query(box, kinds)
  }

  spawnEntity(init: NewEntity): EntityState {
    const entity = this.entities.add(init)
    this.entitiesSettled = false
    const body = entity.kind === "item" ? { item: entity.stack } : {}
    this.rec.emit(
      { kind: "entity.spawn", entityKind: entity.kind, ...body },
      { targetPos: entityBlockPos(entity) },
    )
    return entity
  }

  removeEntity(entity: EntityState): void {
    if (!this.entities.remove(entity)) return
    this.entitiesSettled = false
    this.rec.emit({ kind: "entity.remove" }, { targetPos: entityBlockPos(entity) })
  }

  isRemoved(entity: EntityState): boolean {
    return !this.entities.has(entity)
  }

  updateEntitySection(entity: EntityState): void {
    this.entities.updateSection(entity)
  }

  logEntityMerge(target: EntityState, source: EntityState, count: number): void {
    this.rec.emit(
      { kind: "entity.merge", count },
      { sourcePos: entityBlockPos(source), targetPos: entityBlockPos(target) },
    )
  }

  collisionBoxes(p: Pos, entity: EntityState | null): readonly Box[] {
    const state = this.getState(p)
    const { type, material } = this.states.get(state)
    if (type.id === MOVING_PISTON) {
      const motion = this.getPiston(p)
      return motion ? pistonCollisionBoxes(this, p, motion) : material[MaterialField.collision]
    }
    if (type.id === "minecraft:powder_snow") {
      throw new SimError("E_UNSUPPORTED_MECHANISM", `entity collision with ${type.id}`, { pos: p })
    }
    const boxes =
      type.behavior.collisionShape?.(this, p, state, entity) ?? material[MaterialField.collision]
    if (boxes.length === 0) return boxes
    const [x, y, z] = p
    return boxes.map(([a, b, c, d, e, f]) => [a + x, b + y, c + z, d + x, e + y, f + z])
  }

  fluidAt(p: Pos): FluidState | null {
    return this.states.get(this.getState(p)).material[MaterialField.fluid]
  }

  /** Cold import only: installs entities without spawn events. */
  placeEntity(entity: NewEntity | Extract<EntityState, { kind: "obstacle" }> | BotState): void {
    this.entities.add(entity)
  }

  /** Cold import only: places a state without any lifecycle, notification or record. */
  place(p: Pos, state: StateId) {
    this.grid[this.cellOf(p)] = state
  }

  /** Cold import only: the comparator `OutputSignal` read from the blueprint's block entity. */
  placeComparatorOutput(p: Pos, value: number) {
    this.outputs.set(this.cellOf(p), value)
  }

  /** Cold import only: installs inventory and registers its ticker, if any. */
  placeInventory(p: Pos, data: Extract<CellData, [string, Inventory, ...unknown[]]>) {
    const cell = this.cellOf(p)
    this.inventories.set(cell, data[1])
    if (data[0] === "inventory") return
    if (data[0] === "hopper") this.hopperTimers.set(cell, data[2])
    else this.furnaceTimers.set(cell, data[2])
    this.registerTicker(cell, "active", this.states.typeOf(this.getState(p)), {
      origin: "checkpoint",
    })
  }

  hasPlacedData(p: Pos): boolean {
    const cell = this.cellOf(p)
    return this.outputs.has(cell) || this.inventories.has(cell)
  }

  // ---- RuleWorld: writes ----

  setBlockState(
    p: Pos,
    state: StateId,
    flags: number,
    maxUpdateDepth = DEFAULT_UPDATE_DEPTH,
  ): boolean {
    const cell = this.cellOf(p)
    // Outside the domain the world stays air: writes there are dropped.
    if (cell < 0) return false
    const old = this.grid[cell]!
    if (old === state) return false
    this.changed = true
    const before = this.displayAt(cell)
    this.touch(cell, before)
    this.grid[cell] = state
    const after = this.displayAt(cell)
    const write: Change = { pos: p, state: after.state }
    this.writes.push(write)
    this.rec.emit({ kind: "world.write", before, after, flags }, { targetPos: p })

    const oldType = this.states.typeOf(old)
    const newType = this.states.typeOf(state)
    if (newType.id === MOVING_PISTON) this.pendingPistonWrites.set(cell, write)
    const moved = (flags & MOVED) !== 0
    oldType.behavior.onStateReplaced?.(this, p, old, state, moved)
    if (oldType !== newType) {
      this.outputs.delete(cell)
      this.inventories.delete(cell)
      if (this.hopperTimers.delete(cell) || this.furnaceTimers.delete(cell)) {
        this.unbindTicker(cell)
      }
    }
    if (this.states.typeOf(this.grid[cell]!) !== newType) return false
    newType.behavior.onBlockAdded?.(this, p, state, old, moved)
    if (this.grid[cell] !== state) return true

    if (flags & NOTIFY_NEIGHBORS) {
      this.ncSixWay(p, oldType, null, "set_block_state")
      if (newType.behavior.comparatorOutput) this.updateComparators(p, newType)
    }
    if ((flags & FORCE_STATE) === 0) {
      if (maxUpdateDepth <= 0) {
        throw new SimError("E_VANILLA_UPDATE_LIMIT", "vanilla PP depth limit suppressed updates", {
          pos: p,
          tick: this.rec.tick,
        })
      }
      const f = flags & ~(NOTIFY_NEIGHBORS | SKIP_DROPS)
      oldType.behavior.prepare?.(this, p, old, f, maxUpdateDepth - 1)
      this.updateShapes(p, state, f, maxUpdateDepth - 1)
      newType.behavior.prepare?.(this, p, state, f, maxUpdateDepth - 1)
    }
    return true
  }

  breakBlock(p: Pos, drop: boolean, maxUpdateDepth: number): boolean {
    const old = this.getState(p)
    if (this.states.get(old).material[MaterialField.flags] & MaterialFlag.air) return false
    const fluid = this.fluidBlockState(p)
    if (drop) dropStacks(this, p, old)
    return this.setBlockState(p, fluid, NOTIFY_ALL, maxUpdateDepth)
  }

  /** `World#removeBlock`: replaces the old block with its fluid state without drops. */
  removeBlock(p: Pos, moved: boolean): boolean {
    return this.setBlockState(p, this.fluidBlockState(p), NOTIFY_ALL | (moved ? MOVED : 0))
  }

  private fluidBlockState(p: Pos): StateId {
    const fluid = this.fluidAt(p)
    if (!fluid) return AIR
    const [level, falling] = fluid
    return this.states.parse(`minecraft:water[level=${8 - level + (falling ? 8 : 0)}]`)
  }

  private replace(state: StateId, next: StateId, p: Pos, flags: number, depth: number) {
    if (next === state) return
    if (next === AIR) this.breakBlock(p, (flags & SKIP_DROPS) === 0, depth)
    else this.setBlockState(p, next, flags & ~SKIP_DROPS, depth)
  }

  addPiston(p: Pos, init: Pick<PistonMotion, "pushed" | "facing" | "extending" | "source">) {
    const cell = this.cellOf(p)
    if (cell < 0) return
    if (!this.isMovingPiston(cell)) {
      throw new SimError("E_ENGINE_FAULT", "piston block entity outside a moving piston", {
        pos: p,
      })
    }
    this.touch(cell)
    const motion: PistonMotion = { ...init, progress: 0, lastProgress: 0, savedWorldTime: null }
    const slot = this.tickers.byCell.get(cell)
    if (slot) this.rec.emit({ kind: "ticker.remove", reason: "replaced" }, { targetPos: p })
    this.pistons.set(cell, motion)
    const list = slot?.list ?? (this.tickers.iterating ? "pending" : "active")
    const renderData = this.renderPiston(motion)
    const write = this.pendingPistonWrites.get(cell)
    if (write) {
      // The block entity is created after the state write; attach its motion to that write.
      write.renderData = renderData
      this.pendingPistonWrites.delete(cell)
    }
    const origin = this.rec.emit(
      {
        kind: "ticker.register",
        list,
        replaced: slot !== undefined,
        motion: renderData,
      },
      { targetPos: p },
    )
    if (slot) {
      slot.binding = motion
      slot.origin = origin
    } else {
      this.registerTicker(cell, list, motion, origin)
    }
  }

  private registerTicker(
    cell: number,
    list: TickerSlot["list"],
    binding: NonNullable<TickerSlot["binding"]>,
    origin: LocalOrigin,
  ) {
    const slot = { cell, list, binding, origin }
    this.tickers[list].push(slot)
    this.tickers.byCell.set(cell, slot)
  }

  private unbindTicker(cell: number) {
    // Every live timed block entity has a ticker slot.
    this.tickers.byCell.get(cell)!.binding = null
    this.tickers.byCell.delete(cell)
  }

  private removeBlockEntity(cell: number, p: Pos, reason: "finish" | "landed") {
    this.touch(cell)
    this.pistons.delete(cell)
    this.unbindTicker(cell)
    this.rec.emit({ kind: "ticker.remove", reason }, { targetPos: p })
  }

  finishPiston(p: Pos) {
    const cell = this.cellOf(p)
    const motion = this.pistons.get(cell)
    if (!motion || motion.lastProgress === 2) return
    this.touch(cell)
    motion.progress = motion.lastProgress = 2
    this.removeBlockEntity(cell, p, "finish")
    if (this.isMovingPiston(cell)) {
      const state = motion.source ? AIR : this.postProcess(motion.pushed, p)
      this.setBlockState(p, state, NOTIFY_ALL)
      this.updateNeighbor(p, this.states.typeOf(state), p)
    }
  }

  private isMovingPiston(cell: number): boolean {
    return this.states.typeOf(this.grid[cell] ?? AIR).id === MOVING_PISTON
  }

  getComparatorOutput(p: Pos): number {
    return this.outputs.get(this.cellOf(p)) ?? 0
  }

  setComparatorOutput(p: Pos, value: number) {
    const cell = this.cellOf(p)
    const before = this.outputs.get(cell) ?? 0
    if (before === value) return
    this.changed = true
    this.outputs.set(cell, value)
    this.rec.emit({ kind: "world.comparatorOutput", before, after: value }, { targetPos: p })
  }

  getInventory(p: Pos): Inventory | undefined {
    return this.inventories.get(this.cellOf(p))
  }

  writeInventorySlot(p: Pos, slot: number, stack: ItemStack | null) {
    const cell = this.cellOf(p)
    const inventory = this.inventories.get(cell)!
    const before = inventory[slot]!
    if (before?.id !== stack?.id || before?.count !== stack?.count || before?.tag !== stack?.tag) {
      this.changed = true
      const next = [...inventory]
      next[slot] = stack
      this.inventories.set(cell, next)
    }
    this.rec.emit({ kind: "world.inventory", slot, before, after: stack }, { targetPos: p })
  }

  pick(site: PickSite, p: Pos, weights: readonly number[]): number {
    if (weights.length === 1) return 0
    if (!this.randomness) throw new SimError("E_ENGINE_FAULT", "missing randomness", { pos: p })
    const outcome = this.randomness.pick(site, p, weights)
    this.rec.emit({ kind: "random.pick", site, weights: [...weights], outcome }, { targetPos: p })
    return outcome
  }

  sample(site: SampleSite, p: Pos): JavaRandom {
    if (!this.randomness) throw new SimError("E_ENGINE_FAULT", "missing randomness", { pos: p })
    const stream = this.randomness.sample(site, p)
    const { sample, samples } = stream
    this.rec.emit({ kind: "random.sample", site, sample, samples }, { targetPos: p })
    return stream
  }

  logDispense(p: Pos, slot: number) {
    this.rec.emit({ kind: "dispense", slot }, { targetPos: p })
  }

  markDirty(p: Pos) {
    const state = this.getState(p)
    if (state !== AIR) this.updateComparators(p, this.states.typeOf(state))
  }

  getHopperTimer(p: Pos): HopperTimer {
    const timer = this.hopperTimers.get(this.cellOf(p))
    if (!timer) throw new SimError("E_ENGINE_FAULT", "missing hopper timer", { pos: p })
    return timer
  }

  setHopperTimer(p: Pos, timer: HopperTimer) {
    const cell = this.cellOf(p)
    const before = this.hopperTimers.get(cell)
    if (!before) throw new SimError("E_ENGINE_FAULT", "missing hopper timer", { pos: p })
    const { cooldown, lastTickTime } = timer
    if (before.cooldown === cooldown && before.lastTickTime === lastTickTime) return
    // Advancing the timestamp with the clock leaves its checkpoint-relative value unchanged.
    if (
      before.cooldown !== cooldown ||
      (before.lastTickTime !== lastTickTime &&
        !(before.lastTickTime === this.gameTime - 1 && lastTickTime === this.gameTime))
    ) {
      this.changed = true
    }
    this.hopperTimers.set(cell, timer)
  }

  getFurnaceTimer(p: Pos): FurnaceTimer {
    const timer = this.furnaceTimers.get(this.cellOf(p))
    if (!timer) throw new SimError("E_ENGINE_FAULT", "missing furnace timer", { pos: p })
    return timer
  }

  setFurnaceTimer(p: Pos, timer: FurnaceTimer) {
    const cell = this.cellOf(p)
    const before = this.furnaceTimers.get(cell)
    if (!before) throw new SimError("E_ENGINE_FAULT", "missing furnace timer", { pos: p })
    if (
      before.burnTime === timer.burnTime &&
      before.fuelTime === timer.fuelTime &&
      before.cookTime === timer.cookTime &&
      before.cookTimeTotal === timer.cookTimeTotal
    ) {
      return
    }
    this.changed = true
    this.furnaceTimers.set(cell, timer)
  }

  beginTransfer(mode: TransferMode, source: Pos, target: Pos) {
    this.rec.begin({ kind: "transfer.begin", mode }, { sourcePos: source, targetPos: target })
  }

  endTransfer(moved: ItemStack | null) {
    this.rec.end({ kind: "transfer.end", moved })
  }

  beginExplosion(origin: Vec3, power: number) {
    const [x, y, z] = origin
    this.rec.begin(
      { kind: "explosion.begin", origin, power },
      { targetPos: [Math.floor(x), Math.floor(y), Math.floor(z)] },
    )
  }

  endExplosion() {
    this.rec.end({ kind: "explosion.end" })
  }

  addToCounter(color: string, item: ItemStack) {
    this.rec.emit({ kind: "counter.add", color, item }, { targetPos: this.contextPos() })
  }

  /** Drops burnout entries older than 60 gt from the front, as each torch tick does first. */
  pruneBurnouts() {
    let drop = 0
    while (drop < this.burnouts.length && this.gameTime - this.burnouts[drop]!.time > 60) drop++
    if (drop > 0) this.burnouts = this.burnouts.slice(drop)
  }

  /** `RedstoneTorchBlock#isBurnedOut`: eight recorded turn-offs at this position. */
  isBurnedOut(p: Pos, addNew: boolean): boolean {
    if (this.carpet.redstoneTorchNoBurnout) return false
    if (addNew) this.burnouts.push({ pos: p, time: this.gameTime })
    return this.burnouts.filter((b) => b.pos.join() === p.join()).length >= 8
  }

  logBurnout(p: Pos) {
    this.rec.emit({ kind: "torch.burnout" }, { targetPos: p })
  }

  // ---- RuleWorld: neighbor updates ----

  updateNeighborsAlways(core: Pos, sourceType: BlockType, callSite: NcCallSite = "other") {
    this.ncSixWay(core, sourceType, null, callSite)
  }

  updateNeighborsExcept(core: Pos, sourceType: BlockType, except: Dir) {
    this.ncSixWay(core, sourceType, except, "other")
  }

  updateNeighbor(target: Pos, sourceType: BlockType, sourcePos: Pos) {
    this.ncSingle(target, sourceType, sourcePos, "other")
  }

  updateNeighborWithState(
    state: StateId,
    target: Pos,
    sourceType: BlockType,
    sourcePos: Pos,
    notify: boolean,
  ) {
    this.ncSingle(target, sourceType, sourcePos, "other", state, notify)
  }

  updateComparators(p: Pos, sourceType: BlockType) {
    for (const dir of HORIZONTAL) {
      let target = offset(p, dir)
      let state = this.getState(target)
      const near = this.states.get(state)
      if (
        near.type.id !== "minecraft:comparator" &&
        near.material[MaterialField.flags] & MaterialFlag.solidBlock
      ) {
        target = offset(target, dir)
        state = this.getState(target)
      }
      if (this.states.typeOf(state).id === "minecraft:comparator") {
        this.ncSingle(target, sourceType, p, "update_comparators", state)
      }
    }
  }

  private ncSingle(
    target: Pos,
    source: BlockType,
    neighbor: Pos,
    callSite: NcCallSite,
    captured?: StateId,
    notify = false,
  ) {
    this.spend()
    const call = this.rec.emit(
      {
        kind: "nc.call",
        sourceBlock: source.id,
        updateCore: null,
        neighborPos: neighbor,
        callSite,
        except: null,
      },
      { targetPos: target },
    )
    this.enqueue(
      call,
      {
        entryKind: captured === undefined ? "SimpleEntry" : "StatefulEntry",
        updateCore: null,
        targets: [target],
        ...(captured === undefined ? {} : { capturedTargetState: this.states.get(captured).name }),
      },
      (meta) => ({ ...meta, kind: "single", callSite, target, source, neighbor, captured, notify }),
    )
  }

  private ncSixWay(core: Pos, source: BlockType, except: Dir | null, callSite: NcCallSite) {
    this.spend()
    const call = this.rec.emit({
      kind: "nc.call",
      sourceBlock: source.id,
      updateCore: core,
      neighborPos: core,
      callSite,
      except,
    })
    const targets = NC_ORDER.filter((d) => d !== except).map((d) => offset(core, d))
    this.enqueue(call, { entryKind: "SixWayEntry", updateCore: core, targets }, (meta) => ({
      ...meta,
      kind: "six",
      core,
      source,
      except,
      cursor: NC_ORDER[0] === except ? 1 : 0,
      callSite,
    }))
  }

  /** `AbstractBlockState#updateNeighbors`: six queued `replaceWithStateForNeighborUpdate` calls. */
  updateShapes(core: Pos, sourceState: StateId, flags: number, depth: number) {
    for (const dir of PP_ORDER) {
      this.ppEnqueue(offset(core, dir), core, core, sourceState, dir, OPPOSITE[dir], flags, depth)
    }
  }

  /** `Block#postProcessState`: the same prospective state receives every direction in turn. */
  private postProcess(state: StateId, p: Pos): StateId {
    for (const dir of PP_ORDER) {
      const neighbor = offset(p, dir)
      state = this.directNeighborUpdate(p, state, dir, this.getState(neighbor), neighbor)
    }
    return state
  }

  directNeighborUpdate(
    target: Pos,
    state: StateId,
    direction: Dir,
    neighborState: StateId,
    neighborPos: Pos,
  ): StateId {
    this.spend()
    const fields: Pp = {
      mode: "direct",
      updateCore: null,
      neighborPos,
      neighborState: this.states.get(neighborState).name,
      directionFromCore: null,
      callbackDirection: direction,
      flags: null,
      updateDepth: null,
    }
    const call = this.rec.emit({ kind: "pp.call", ...fields }, { targetPos: target })
    return this.ppCallback(state, neighborState, fields, { parent: call, targetPos: target })
  }

  /** `World#replaceWithStateForNeighborUpdate`: one queued PP to `target`, from `neighborPos`. */
  replaceWithStateForNeighborUpdate(
    direction: Dir,
    neighborState: StateId,
    target: Pos,
    neighborPos: Pos,
    flags: number,
    depth: number,
  ) {
    this.ppEnqueue(target, null, neighborPos, neighborState, null, direction, flags, depth)
  }

  private ppEnqueue(
    target: Pos,
    core: Pos | null,
    neighbor: Pos,
    neighborState: StateId,
    fromCore: Dir | null,
    callback: Dir,
    flags: number,
    depth: number,
  ) {
    const stateName = this.states.get(neighborState).name
    this.spend()
    const call = this.rec.emit(
      {
        kind: "pp.call",
        mode: "queued",
        updateCore: core,
        neighborPos: neighbor,
        neighborState: stateName,
        directionFromCore: fromCore,
        callbackDirection: callback,
        flags,
        updateDepth: depth,
      },
      { targetPos: target },
    )
    this.enqueue(
      call,
      {
        entryKind: "StateReplacementEntry",
        updateCore: core,
        targets: [target],
        neighborState: stateName,
      },
      (meta) => ({
        ...meta,
        kind: "replace",
        target,
        core,
        neighbor,
        neighborState,
        fromCore,
        callback,
        flags,
        depth,
      }),
    )
  }

  /** `ChainRestrictedNeighborUpdater#enqueue`: nested requests wait in `pending` until the callback returns. */
  private enqueue(
    call: EventId,
    registration: {
      entryKind: "SixWayEntry" | "SimpleEntry" | "StatefulEntry" | "StateReplacementEntry"
      updateCore: Pos | null
      targets: Pos[]
      neighborState?: string
      capturedTargetState?: string
    },
    make: (meta: EntryMeta) => Entry,
  ) {
    const u = this.updater
    if (u.depth >= VANILLA_CHAIN_LIMIT) {
      throw new SimError(
        "E_VANILLA_UPDATE_LIMIT",
        "vanilla chained neighbor update limit reached",
        {
          tick: this.rec.tick,
          limit: VANILLA_CHAIN_LIMIT,
        },
      )
    }
    const id = this.rec.nextId()
    this.rec.emit(
      {
        kind: "update.enqueue",
        ...registration,
        parentEntryId: u.current?.entry.id ?? null,
        directionFrame: u.current?.entry.kind === "six" ? u.current.dir : null,
      },
      {
        parent: call,
        updateEntryId: id,
        targetPos: registration.entryKind === "SixWayEntry" ? null : registration.targets[0]!,
      },
    )
    const entry = make({ id, call, sourcePos: this.contextPos() })
    const nested = u.depth > 0
    u.depth++
    if (nested) {
      u.pending.push(entry)
      return
    }
    u.queue.push(entry)
    try {
      while (u.queue.length > 0 || u.pending.length > 0) {
        for (let i = u.pending.length - 1; i >= 0; i--) u.queue.push(u.pending[i]!)
        u.pending.length = 0
        const top = u.queue.at(-1)!
        while (u.pending.length === 0) {
          if (!this.runEntry(top)) {
            u.queue.pop()
            break
          }
        }
      }
    } finally {
      u.queue.length = 0
      u.pending.length = 0
      u.depth = 0
      u.current = null
    }
  }

  private contextPos(): Pos | null {
    return this.rec.peekPos()
  }

  /** Runs one step of an updater entry; returns whether it has more directions to run. */
  private runEntry(entry: Entry): boolean {
    const links = { parent: entry.call, updateEntryId: entry.id, sourcePos: entry.sourcePos }
    switch (entry.kind) {
      case "six": {
        const dir = NC_ORDER[entry.cursor++]!
        this.updater.current = { entry, dir }
        this.respondNc(entry, offset(entry.core, dir), entry.core, entry.core, dir, links)
        if (entry.cursor < NC_ORDER.length && NC_ORDER[entry.cursor] === entry.except) {
          entry.cursor++
        }
        this.updater.current = null
        return entry.cursor < NC_ORDER.length
      }
      case "single":
        this.updater.current = { entry, dir: null }
        this.respondNc(entry, entry.target, null, entry.neighbor, null, links)
        this.updater.current = null
        return false
      case "replace": {
        this.updater.current = { entry, dir: null }
        this.respondPp(entry, links)
        this.updater.current = null
        return false
      }
    }
  }

  private respondNc(
    entry: Extract<Entry, { kind: "six" | "single" }>,
    target: Pos,
    core: Pos | null,
    neighbor: Pos,
    dir: Dir | null,
    links: { parent: EventId; updateEntryId: EventId; sourcePos: Pos | null },
  ) {
    this.spend()
    const source = entry.source
    const fields = {
      sourceBlock: source.id,
      updateCore: core,
      neighborPos: neighbor,
      callSite: entry.callSite,
      directionFromCore: dir,
    }
    const at = { ...links, targetPos: target }
    if (this.cellOf(target) < 0) {
      this.rec.emit({ kind: "nc.drop", ...fields, reason: "outside_simulation" }, at)
      return
    }
    this.rec.emit({ kind: "nc.dispatch", ...fields }, at)
    const state =
      entry.kind === "single" && entry.captured !== undefined
        ? entry.captured
        : this.getState(target)
    this.rec.begin({ kind: "nc.respond.begin", ...fields, state: this.states.get(state).name }, at)
    this.states
      .typeOf(state)
      .behavior.neighborUpdate?.(
        this,
        target,
        state,
        source,
        neighbor,
        entry.kind === "single" && entry.notify,
      )
    this.rec.end({ kind: "nc.respond.end", ...fields })
  }

  private respondPp(
    entry: Extract<Entry, { kind: "replace" }>,
    links: { parent: EventId; updateEntryId: EventId; sourcePos: Pos | null },
  ) {
    this.spend()
    const fields = {
      mode: "queued" as const,
      updateCore: entry.core,
      neighborPos: entry.neighbor,
      neighborState: this.states.get(entry.neighborState).name,
      directionFromCore: entry.fromCore,
      callbackDirection: entry.callback,
      flags: entry.flags,
      updateDepth: entry.depth,
    }
    const at = { ...links, targetPos: entry.target }
    if (this.cellOf(entry.target) < 0) {
      this.rec.emit({ kind: "pp.drop", ...fields, reason: "outside_simulation" }, at)
      return
    }
    const state = this.getState(entry.target)
    const next = this.ppCallback(state, entry.neighborState, fields, at)
    // `Block.replace`: the resulting write belongs to the PP call.
    this.rec.within(entry.call, entry.target, () => {
      this.replace(state, next, entry.target, entry.flags, entry.depth)
    })
  }

  private ppCallback(
    state: StateId,
    neighborState: StateId,
    fields: Pp,
    at: { parent: EventId; targetPos: Pos; updateEntryId?: EventId; sourcePos?: Pos | null },
  ): StateId {
    this.rec.begin({ kind: "pp.respond.begin", ...fields, state: this.states.get(state).name }, at)
    const next =
      this.states
        .typeOf(state)
        .behavior.getStateForNeighborUpdate?.(
          this,
          at.targetPos,
          state,
          fields.callbackDirection,
          neighborState,
          fields.neighborPos,
        ) ?? state
    this.rec.end({ kind: "pp.respond.end", ...fields, returned: this.states.get(next).name })
    return next
  }

  // ---- RuleWorld: scheduled ticks ----

  scheduleBlockTick(p: Pos, type: BlockType, delay: number, priority: Priority = 0) {
    this.spend()
    const item: Scheduled = {
      pos: p,
      block: type.id,
      triggerTick: this.gameTime + delay,
      priority,
      subTickOrder: this.nextSubTickOrder++,
    }
    const cell = this.cellOf(p)
    if (cell < 0) {
      this.rec.emit(
        { kind: "tileTick.reject", item, delay, reason: "outside_simulation" },
        { targetPos: p },
      )
      return
    }
    const existing = this.ticks.waitingItem(cell, type.index)
    if (existing) {
      this.rec.emit(
        { kind: "tileTick.duplicate", item, delay },
        { targetPos: p, fromEventId: existing.origin },
      )
      return
    }
    this.changed = true
    const origin = this.rec.nextId()
    this.ticks.schedule({
      cell,
      type: type.index,
      triggerTick: item.triggerTick,
      priority,
      subTickOrder: item.subTickOrder,
      origin,
    })
    this.rec.emit({ kind: "tileTick.enqueue", item, delay }, { targetPos: p })
  }

  scheduleFluidTick(p: Pos, fluid: Fluid, delay: number) {
    this.spend()
    const item: ScheduledFluid = {
      pos: p,
      fluid,
      triggerTick: this.gameTime + delay,
      subTickOrder: this.nextSubTickOrder++,
    }
    const cell = this.cellOf(p)
    if (cell < 0) {
      this.rec.emit(
        { kind: "fluidTick.reject", item, delay, reason: "outside_simulation" },
        { targetPos: p },
      )
      return
    }
    const type = FLUIDS.indexOf(fluid)
    const existing = this.fluidTicks.waitingItem(cell, type)
    if (existing) {
      this.rec.emit(
        { kind: "fluidTick.duplicate", item, delay },
        { targetPos: p, fromEventId: existing.origin },
      )
      return
    }
    this.changed = true
    const origin = this.rec.nextId()
    this.fluidTicks.schedule({
      cell,
      type,
      triggerTick: item.triggerTick,
      priority: 0,
      subTickOrder: item.subTickOrder,
      origin,
    })
    this.rec.emit({ kind: "fluidTick.enqueue", item, delay }, { targetPos: p })
  }

  isQueued(p: Pos, type: BlockType): boolean {
    const cell = this.cellOf(p)
    return this.query(
      p,
      type,
      "isQueued",
      cell >= 0 && this.ticks.waitingItem(cell, type.index) !== undefined,
    )
  }

  isTicking(p: Pos, type: BlockType): boolean {
    const cell = this.cellOf(p)
    return this.query(
      p,
      type,
      "isTicking",
      cell >= 0 && this.ticks.readyKeys.has(this.ticks.key(cell, type.index)),
    )
  }

  private query(
    p: Pos,
    type: BlockType,
    query: "isQueued" | "isTicking",
    result: boolean,
  ): boolean {
    this.spend()
    this.rec.emit(
      { kind: "tileTick.query", key: { pos: p, block: type.id }, query, result },
      { targetPos: p },
    )
    return result
  }

  // ---- RuleWorld: block events and effects ----

  addBlockEvent(p: Pos, type: BlockType, eventType: number, data: number) {
    this.spend()
    const key: BlockEventKey = { pos: p, block: type.id, eventType, data }
    const cell = this.cellOf(p)
    if (cell < 0) {
      this.rec.emit(
        { kind: "blockEvent.reject", key, reason: "outside_simulation" },
        { targetPos: p },
      )
      return
    }
    const k = `${cell},${type.index},${eventType},${data}`
    if (this.blockEventKeys.has(k)) {
      const existing = this.blockEvents.find(
        (e) => `${e.cell},${e.type.index},${e.eventType},${e.data}` === k,
      )!
      this.rec.emit(
        { kind: "blockEvent.duplicate", key },
        { targetPos: p, fromEventId: existing.origin },
      )
      return
    }
    this.changed = true
    this.blockEventKeys.add(k)
    this.blockEvents.push({ cell, type, eventType, data, origin: this.rec.nextId() })
    this.rec.emit({ kind: "blockEvent.enqueue", key }, { targetPos: p })
  }

  emitNoteParticle(p: Pos, note: number) {
    const source = this.rec.innermost("blockEvent.execute.begin")
    if (!source) {
      throw new SimError("E_ENGINE_FAULT", "note particle outside a block event callback")
    }
    this.effects.push({ type: "noteParticle", pos: p, note, sourceEventId: source })
  }

  // ---- advancing ----

  /** Enable or disable event recording between frames. */
  setTrace(on: boolean): void {
    this.rec.trace = on
  }

  /** Between-ticks action frame. A seeded graph track also records its seed here. */
  entry(action: ActionInput | null, source?: "live" | { seed: number; seeds: number }): Frame {
    this.rec.tick = this.gameTime
    this.rec.phase = "between_ticks"
    if (source && source !== "live") {
      this.rec.emit(
        { kind: "random.seed", ...source },
        { parent: null, sourcePos: null, targetPos: null },
      )
    }
    if (action) {
      if (action.cutUnpress) this.cutTarget = action.at
      const state = this.getState(action.at)
      const type = this.states.typeOf(state)
      const head = { actionId: action.id, actionType: action.type, block: type.id }
      this.rec.begin(
        { kind: "action.begin", ...head, ...(action.half ? { half: action.half } : {}) },
        { parent: null, sourcePos: null, targetPos: action.at },
      )
      if (type.behavior.onUse?.(this, action.at, state) !== "CONSUME") {
        throw new SimError("E_ENGINE_FAULT", `validated action ${action.id} was not consumed`)
      }
      this.rec.end({ kind: "action.end", actionId: action.id, result: "CONSUME" })
    }
    // Graph tracks include the initial bot turn. Live turns belong to step alone.
    if (source !== "live") this.tickPlayerActionBots()
    this.cutUnpress(this.settled)
    return this.commit()
  }

  /** One full game tick: scheduled ticks, random ticks, block events, entities, block entities. */
  step(randomTicks: readonly Pos[] = []): Frame {
    this.changed = false
    this.gameTime++
    this.rec.tick = this.gameTime
    this.inBlockTick = true
    this.runBlockTicks()
    this.runFluidTicks()
    this.rec.phase = "randomTicks"
    for (const randomTick of randomTicks) {
      this.spend()
      const state = this.getState(randomTick)
      const { name, type } = this.states.get(state)
      this.rec.begin({ kind: "randomTick.begin", state: name }, { targetPos: randomTick })
      type.behavior.randomTick?.(this, randomTick, state)
      this.rec.end({ kind: "randomTick.end" })
    }
    this.rec.phase = "blockEvents"
    this.runBlockEvents()
    this.inBlockTick = false
    this.rec.phase = "entities"
    this.tickEntities()
    this.rec.phase = "blockEntities"
    this.tickBlockEntities()
    this.tickPlayerActionBots()
    this.cutUnpress(!this.changed)
    const frame = this.commit()
    this.settled = !this.changed
    return frame
  }

  private tickEntities(): void {
    this.entitiesSettled = true
    if (!this.entities.hasMoving()) return
    const list = this.entities.tickList()
    const before = list.map((entity) => JSON.stringify(entity))
    for (const entity of list) {
      if (entity.kind === "obstacle" || !this.entities.has(entity)) continue
      if (entity.kind === "bot") {
        // Live bots index the specs in their world's context.
        const spec = this.ctx.bots![entity.bot]
        if (spec.stage === "entity") {
          this.spend()
          this.tickBot(entity, spec)
        }
        continue
      }
      this.spend()
      if (entity.kind === "item") {
        entity.ageMod40 = (entity.ageMod40 + 1) % 40
        if (this.ctx.trackItemAge && !entity.infiniteAge) entity.itemAge ??= 0
      }
      tickEntity(this, entity)
      if (this.cellOf(entityBlockPos(entity)) < 0) this.removeEntity(entity)
    }
    this.entitiesSettled &&= list.every((entity, index) => JSON.stringify(entity) === before[index])
  }

  private tickPlayerActionBots(): void {
    const bots = this.ctx.bots
    if (!bots?.some((spec) => spec.stage === "playerAction")) return
    this.rec.phase = "between_ticks"
    for (const entity of this.entities.tickList()) {
      if (entity.kind !== "bot") continue
      const spec = bots[entity.bot]
      if (spec.stage !== "playerAction") continue
      this.spend()
      const before = this.entitiesSettled ? JSON.stringify(entity) : undefined
      this.tickBot(entity, spec)
      this.entitiesSettled &&= JSON.stringify(entity) === before
    }
  }

  private tickBot(bot: BotState, spec: BotSpec): void {
    if (spec.delay > 0) {
      if (!this.botConditionsHold(spec)) {
        bot.wait = spec.delay
        return
      }
      if (bot.wait > 0) {
        bot.wait--
        return
      }
    }
    useTick(bot, spec.use, () => this.attemptBotPlacement(spec))
  }

  private botConditionsHold(spec: BotSpec): boolean {
    return spec.when.every(({ at, props }) => {
      const actual = this.states.get(this.getState(at)).props
      return props.every(([key, value]) => actual[key] === value)
    })
  }

  private attemptBotPlacement(spec: BotSpec): boolean {
    if (!this.botConditionsHold(spec)) return false
    const { type, name } = this.states.get(spec.state)
    for (const pos of spec.at) {
      if (!(this.states.get(this.getState(pos)).material[MaterialField.flags] & MaterialFlag.air)) {
        continue
      }
      if (!type.behavior.canPlaceAt?.(this, pos, spec.state)) continue
      this.rec.begin(
        { kind: "bot.use.begin", bot: spec.id, state: name },
        { parent: null, sourcePos: null, targetPos: pos },
      )
      this.setBlockState(pos, spec.state, NOTIFY_ALL)
      this.rec.end({ kind: "bot.use.end", bot: spec.id })
      return true
    }
    return false
  }

  randomTickCandidates(): RandomTickCandidate[] {
    const candidates: RandomTickCandidate[] = []
    const speed = this.gamerules.randomTickSpeed / 4096
    if (speed === 0) return candidates
    for (let cell = 0; cell < this.grid.length; cell++) {
      const state = this.grid[cell]!
      const chanceAt = this.states.typeOf(state).behavior.randomTickChance
      if (!chanceAt) continue
      const pos = this.posOf(cell)
      const chance = chanceAt(this, pos, state)
      if (chance > 0) candidates.push({ pos, chance: chance * speed })
    }
    candidates.sort((a, b) => comparePos(a.pos, b.pos))
    return candidates
  }

  isQuiet(): boolean {
    return this.ticks.size === 0 && this.isOtherwiseQuiet(this.settled)
  }

  /**
   * Quiet with nothing a random tick could change: every later tick is a no-op until
   * an interaction. Scans every block for random ticks once the world is quiet.
   */
  isFrozen(): boolean {
    // A bot can place a block every tick without changing its counters.
    if (this.gameTime > 0 && !this.settled) return false
    return this.isQuiet() && this.randomTickCandidates().length === 0
  }

  private isOtherwiseQuiet(settled: boolean): boolean {
    return (
      this.ready.length === 0 &&
      this.fluidTicks.size === 0 &&
      this.blockEvents.length === 0 &&
      this.pistons.size === 0 &&
      (this.gameTime === 0 ? !this.entities.hasMoving() : this.entitiesSettled) &&
      (settled || (this.hopperTimers.size === 0 && this.furnaceTimers.size === 0))
    )
  }

  private cutUnpress(settled: boolean): void {
    const target = this.cutTarget
    if (target === undefined || this.ticks.size !== 1 || !this.isOtherwiseQuiet(settled)) return
    const type = this.states.typeOf(this.getState(target))
    const item = this.ticks.waitingItem(this.cellOf(target), type.index)
    if (item === undefined) return
    this.ticks.pop()
    this.ticks.readyKeys.delete(this.ticks.key(item.cell, item.type))
    this.rec.emit(
      { kind: "tileTick.cut", item: this.scheduled(item) },
      { parent: null, sourcePos: null, targetPos: target, fromEventId: item.origin },
    )
    this.cutTarget = undefined
  }

  private runBlockTicks() {
    this.rec.phase = "blockTicks.collect"
    const now = this.gameTime
    while (this.ready.length < TICK_BATCH && (this.ticks.peek()?.triggerTick ?? Infinity) <= now) {
      this.spend()
      const item = this.ticks.pop()
      this.ready.push(item)
      this.rec.emit(
        { kind: "tileTick.dequeue", item: this.scheduled(item) },
        {
          parent: null,
          sourcePos: null,
          targetPos: this.posOf(item.cell),
          fromEventId: item.origin,
        },
      )
    }
    if (this.ready.length === TICK_BATCH && (this.ticks.peek()?.triggerTick ?? Infinity) <= now) {
      this.rec.emit(
        { kind: "tileTick.limit", completed: TICK_BATCH, limit: TICK_BATCH },
        { parent: null, sourcePos: null },
      )
    }
    this.rec.phase = "blockTicks.run"
    for (const item of this.ready) {
      this.ticks.readyKeys.delete(this.ticks.key(item.cell, item.type))
      const p = this.posOf(item.cell)
      const state = this.grid[item.cell]!
      const type = this.states.typeOf(state)
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: item.origin }
      const wire = this.scheduled(item)
      if (type.index !== item.type) {
        this.rec.emit(
          {
            kind: "tileTick.skip",
            item: wire,
            reason: "type_mismatch",
            state: this.states.get(state).name,
          },
          links,
        )
        continue
      }
      this.rec.begin(
        { kind: "tileTick.execute.begin", item: wire, state: this.states.get(state).name },
        links,
      )
      type.behavior.scheduledTick?.(this, p, state)
      this.rec.end({ kind: "tileTick.execute.end", item: wire })
    }
    this.ready = []
  }

  private runFluidTicks() {
    this.rec.phase = "fluidTicks.collect"
    const now = this.gameTime
    const queue = this.fluidTicks
    const ready: ScheduledTick[] = []
    while (ready.length < TICK_BATCH && (queue.peek()?.triggerTick ?? Infinity) <= now) {
      this.spend()
      const item = queue.pop()
      ready.push(item)
      const wire = this.scheduledFluid(item)
      this.rec.emit(
        { kind: "fluidTick.dequeue", item: wire },
        { parent: null, sourcePos: null, targetPos: wire.pos, fromEventId: item.origin },
      )
    }
    if (ready.length === TICK_BATCH && (queue.peek()?.triggerTick ?? Infinity) <= now) {
      this.rec.emit(
        { kind: "fluidTick.limit", completed: TICK_BATCH, limit: TICK_BATCH },
        { parent: null, sourcePos: null },
      )
    }
    this.rec.phase = "fluidTicks.run"
    for (const item of ready) {
      queue.readyKeys.delete(queue.key(item.cell, item.type))
      const wire = this.scheduledFluid(item)
      const p = wire.pos
      const fluid = this.fluidAt(p)
      const state = this.states.get(this.getState(p)).name
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: item.origin }
      if (fluid === null || fluidOf(fluid) !== wire.fluid) {
        this.rec.emit({ kind: "fluidTick.skip", item: wire, reason: "type_mismatch", state }, links)
        continue
      }
      this.rec.begin({ kind: "fluidTick.execute.begin", item: wire, state }, links)
      waterTick(this, p, fluid)
      this.rec.end({ kind: "fluidTick.execute.end", item: wire })
    }
  }

  private runBlockEvents() {
    let head = 0
    while (head < this.blockEvents.length) {
      this.spend()
      const event = this.blockEvents[head++]!
      this.blockEventKeys.delete(
        `${event.cell},${event.type.index},${event.eventType},${event.data}`,
      )
      const p = this.posOf(event.cell)
      const key: BlockEventKey = {
        pos: p,
        block: event.type.id,
        eventType: event.eventType,
        data: event.data,
      }
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: event.origin }
      this.rec.emit({ kind: "blockEvent.dequeue", key }, links)
      const state = this.grid[event.cell]!
      const type = this.states.typeOf(state)
      const name = this.states.get(state).name
      if (type !== event.type) {
        this.rec.emit({ kind: "blockEvent.skip", key, reason: "type_mismatch", state: name }, links)
        continue
      }
      this.rec.begin({ kind: "blockEvent.execute.begin", key, state: name }, links)
      const result =
        type.behavior.onSyncedBlockEvent?.(this, p, state, event.eventType, event.data) ??
        "no_handler"
      this.rec.end({
        kind: "blockEvent.execute.end",
        key,
        ...(result === true ? { handled: true } : { handled: false, reason: result }),
      })
    }
    this.blockEvents = []
  }

  private tickBlockEntities() {
    const { active, pending } = this.tickers
    this.tickers.iterating = true
    for (const slot of pending) {
      slot.list = "active"
      active.push(slot)
    }
    pending.length = 0
    let keep = 0
    for (const slot of active) {
      const { cell, binding } = slot
      if (!binding) continue
      active[keep++] = slot
      this.spend()
      const p = this.posOf(cell)
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: slot.origin }
      if ("behavior" in binding) {
        const state = this.grid[cell]!
        if (this.states.typeOf(state) !== binding) {
          this.rec.emit({ kind: "ticker.skip", reason: "invalid_state" }, links)
          continue
        }
        this.rec.begin({ kind: "ticker.execute.begin", motion: null }, links)
        binding.behavior.tick?.(this, p, state)
        this.rec.end({ kind: "ticker.execute.end", motion: null })
        continue
      }
      const motion = binding
      if (!this.isMovingPiston(cell)) {
        this.rec.emit({ kind: "ticker.skip", reason: "invalid_state" }, links)
        continue
      }
      this.rec.begin({ kind: "ticker.execute.begin", motion: this.renderPiston(motion) }, links)
      this.touch(cell)
      motion.savedWorldTime = this.gameTime
      motion.lastProgress = motion.progress
      if (motion.lastProgress === 2) this.landPiston(cell, p, motion.pushed)
      else {
        const nextProgress = motion.lastProgress === 0 ? 1 : 2
        pushPistonEntities(this, p, motion, nextProgress)
        motion.progress = nextProgress
      }
      const end = slot.binding
      this.rec.end({
        kind: "ticker.execute.end",
        motion: end && !("behavior" in end) ? this.renderPiston(end) : null,
      })
    }
    active.length = keep
    this.tickers.iterating = false
  }

  private landPiston(cell: number, p: Pos, pushed: StateId) {
    this.removeBlockEntity(cell, p, "landed")
    const state = this.postProcess(pushed, p)
    if (state === AIR) {
      this.setBlockState(p, pushed, NO_REDRAW | FORCE_STATE | MOVED)
      this.replace(pushed, AIR, p, NOTIFY_ALL, DEFAULT_UPDATE_DEPTH)
    } else {
      // Only the landing tick drops the water; `finishPiston` keeps a waterlogged payload.
      const dry =
        this.states.get(state).material[MaterialField.flags] & MaterialFlag.waterlogged
          ? this.states.with(state, "waterlogged", "false")
          : state
      this.setBlockState(p, dry, NOTIFY_ALL | MOVED)
      this.updateNeighbor(p, this.states.typeOf(dry), p)
    }
  }

  private commit(): Frame {
    const events = this.rec.take()
    const delta: Change[] = []
    for (const [cell, before] of this.touched) {
      const now = this.displayAt(cell)
      if (JSON.stringify(now) !== before) delta.push({ pos: this.posOf(cell), ...now })
    }
    delta.sort((a, b) => comparePos(a.pos, b.pos))
    const core: CoreFrame = { delta, writes: this.writes, effects: this.effects }
    const entities = this.entities.snapshots()
    if (entities !== undefined) core.entities = entities
    const frame: Frame = { core, events }
    this.touched.clear()
    this.writes = []
    this.pendingPistonWrites.clear()
    this.effects = []
    this.work = 0
    return frame
  }

  private spend() {
    if (++this.work > this.workLimit) {
      throw new SimError("E_TICK_WORK_LIMIT", "too much work in one frame", {
        tick: this.rec.tick,
        phase: this.rec.phase,
        completed: this.workLimit,
        limit: this.workLimit,
      })
    }
  }

  private touch(cell: number, before?: Cell) {
    if (!this.touched.has(cell)) {
      this.touched.set(cell, JSON.stringify(before ?? this.displayAt(cell)))
    }
  }

  private displayAt(cell: number): Cell {
    const id = this.grid[cell]!
    if (id === AIR) return { state: null }
    const { name: state, type } = this.states.get(id)
    const motion = type.id === MOVING_PISTON ? this.pistons.get(cell) : undefined
    return motion ? { state, renderData: this.renderPiston(motion) } : { state }
  }

  private renderPiston(motion: PistonMotion): PistonRender {
    return {
      kind: "moving_piston",
      pushedState: this.states.get(motion.pushed).name,
      facing: motion.facing,
      extending: motion.extending,
      source: motion.source,
      progress: PISTON_PROGRESS[motion.progress],
      lastProgress: PISTON_PROGRESS[motion.lastProgress],
    }
  }

  private scheduled(item: ScheduledTick): Scheduled {
    return {
      pos: this.posOf(item.cell),
      block: this.ctx.ruleset.typeAt(item.type).id,
      triggerTick: item.triggerTick,
      priority: item.priority,
      subTickOrder: item.subTickOrder,
    }
  }

  private scheduledFluid(item: ScheduledTick): ScheduledFluid {
    return {
      pos: this.posOf(item.cell),
      // Fluid queue items use indexes into FLUIDS.
      fluid: FLUIDS[item.type]!,
      triggerTick: item.triggerTick,
      subTickOrder: item.subTickOrder,
    }
  }

  // ---- snapshots and checkpoints ----

  /** Non-air cells in `(x, y, z)` order: the display projection. */
  displayCells(): Change[] {
    const cells: Change[] = []
    for (let cell = 0; cell < this.grid.length; cell++) {
      if (this.grid[cell] !== AIR) cells.push({ pos: this.posOf(cell), ...this.displayAt(cell) })
    }
    cells.sort((a, b) => comparePos(a.pos, b.pos))
    return cells
  }

  queueSeed(baseTick: number): Pick<CheckpointRecord, "blockTicks" | "blockEvents"> {
    return {
      // Renumbering keeps relative order; new requests still sort after every stored one.
      blockTicks: this.ticks.sorted().map((item, i) => {
        const s = this.scheduled(item)
        return [s.pos, s.block, s.triggerTick - baseTick, s.priority, i]
      }),
      blockEvents: this.blockEvents.map((e) => [
        this.posOf(e.cell),
        e.type.id,
        e.eventType,
        e.data,
      ]),
    }
  }

  /** Only valid between ticks, when no callback or updater drain is running. */
  record(): CheckpointRecord {
    const t = this.gameTime
    const cells: CheckpointRecord["cells"] = []
    for (let cell = 0; cell < this.grid.length; cell++) {
      const id = this.grid[cell]!
      if (id === AIR) continue
      const { name, type } = this.states.get(id)
      const motion = this.pistons.get(cell)
      let data: CellData = null
      if (motion) {
        data = [
          "piston",
          {
            pushed: this.states.get(motion.pushed).name,
            facing: motion.facing,
            extending: motion.extending,
            source: motion.source,
            progress: PISTON_PROGRESS[motion.progress],
            lastProgress: PISTON_PROGRESS[motion.lastProgress],
            savedWorldTime: motion.savedWorldTime === null ? null : motion.savedWorldTime - t,
          },
        ]
      } else if (type.blockEntity === "comparator") {
        data = ["comparator", this.outputs.get(cell) ?? 0]
      } else {
        const inventory = this.inventories.get(cell)
        if (inventory) {
          const hopper = this.hopperTimers.get(cell)
          const furnace = this.furnaceTimers.get(cell)
          if (hopper) {
            const { cooldown, lastTickTime } = hopper
            data = [
              "hopper",
              inventory,
              { cooldown, lastTickTime: lastTickTime === null ? null : lastTickTime - t },
            ]
          } else if (furnace) {
            data = ["furnace", inventory, furnace]
          } else {
            data = ["inventory", inventory]
          }
        }
      }
      cells.push([this.posOf(cell), name, data])
    }
    cells.sort(([a], [b]) => comparePos(a, b))
    return {
      bounds: { min: this.ctx.bounds.min, max: this.ctx.bounds.max },
      placementOffset: this.ctx.placementOffset,
      gameTime: 0,
      cells,
      ...this.queueSeed(t),
      fluidTicks: this.fluidTicks.sorted().map((item, i) => {
        const s = this.scheduledFluid(item)
        return [s.pos, s.fluid, s.triggerTick - t, i]
      }),
      nextSubTickOrder: Math.max(this.ticks.size, this.fluidTicks.size),
      tickerActive: this.liveTickerPositions(this.tickers.active),
      tickerPending: this.liveTickerPositions(this.tickers.pending),
      // Entries already past the window can never be read again; boundary age 60 is kept.
      burnout: this.burnouts.filter((b) => t - b.time <= 60).map((b) => [b.pos, b.time - t]),
      ...this.entities.record(),
    }
  }

  private liveTickerPositions(slots: TickerSlot[]): Pos[] {
    const positions: Pos[] = []
    for (const slot of slots) {
      if (slot.binding) positions.push(this.posOf(slot.cell))
    }
    return positions
  }

  /** Live state at a tick boundary that is not part of the graph checkpoint identity. */
  transient(): WorldTransient {
    return {
      nextEventId: this.rec.nextId(),
      cutTarget: this.cutTarget,
      settled: this.settled,
      entitiesSettled: this.entitiesSettled,
    }
  }

  static restore(
    ctx: SimContext,
    record: CheckpointRecord,
    randomness?: Randomness,
    options?: { trace?: boolean; gameTime?: number; transient?: WorldTransient },
  ): World {
    const w = new World(ctx, randomness, options)
    const gameTime = options?.gameTime ?? 0
    w.gameTime = gameTime
    w.rec.tick = gameTime
    if (options?.transient) {
      const { nextEventId, cutTarget, settled, entitiesSettled } = options.transient
      w.rec.restoreNextId(nextEventId)
      w.cutTarget = cutTarget
      w.settled = settled
      w.entitiesSettled = entitiesSettled
    }
    w.entities.restore(record)
    for (const [p, name, data] of record.cells) {
      const cell = w.cellOf(p)
      w.grid[cell] = ctx.states.parse(name)
      if (data?.[0] === "comparator") w.outputs.set(cell, data[1])
      if (data?.[0] === "inventory" || data?.[0] === "hopper" || data?.[0] === "furnace") {
        w.inventories.set(cell, data[1])
        if (data[0] === "hopper") {
          const { cooldown, lastTickTime } = data[2]
          w.hopperTimers.set(cell, {
            cooldown,
            lastTickTime: lastTickTime === null ? null : gameTime + lastTickTime,
          })
        }
        if (data[0] === "furnace") w.furnaceTimers.set(cell, data[2])
      }
      if (data?.[0] === "piston") {
        const motion = data[1]
        w.pistons.set(cell, {
          ...motion,
          pushed: ctx.states.parse(motion.pushed),
          progress: (motion.progress * 2) as PistonMotion["progress"],
          lastProgress: (motion.lastProgress * 2) as PistonMotion["lastProgress"],
          savedWorldTime: motion.savedWorldTime === null ? null : gameTime + motion.savedWorldTime,
        })
      }
    }
    for (const [p, block, triggerTick, priority, subTickOrder] of record.blockTicks) {
      const type = ctx.ruleset.type(block)!
      w.ticks.schedule({
        cell: w.cellOf(p),
        type: type.index,
        triggerTick: gameTime + triggerTick,
        priority,
        subTickOrder,
        origin: { origin: "checkpoint" },
      })
    }
    for (const [p, fluid, triggerTick, subTickOrder] of record.fluidTicks) {
      w.fluidTicks.schedule({
        cell: w.cellOf(p),
        type: FLUIDS.indexOf(fluid),
        triggerTick: gameTime + triggerTick,
        priority: 0,
        subTickOrder,
        origin: { origin: "checkpoint" },
      })
    }
    w.nextSubTickOrder = record.nextSubTickOrder
    for (const [p, block, eventType, data] of record.blockEvents) {
      const type = ctx.ruleset.type(block)!
      const cell = w.cellOf(p)
      w.blockEventKeys.add(`${cell},${type.index},${eventType},${data}`)
      w.blockEvents.push({ cell, type, eventType, data, origin: { origin: "checkpoint" } })
    }
    w.burnouts = record.burnout.map(([pos, time]) => ({ pos, time: gameTime + time }))
    for (const [list, positions] of [
      ["active", record.tickerActive],
      ["pending", record.tickerPending],
    ] as const) {
      for (const p of positions) {
        const cell = w.cellOf(p)
        const binding = w.pistons.get(cell) ?? ctx.states.typeOf(w.getState(p))
        w.registerTicker(cell, list, binding, { origin: "checkpoint" })
      }
    }
    return w
  }
}

export interface WorldTransient {
  readonly nextEventId: EventId
  readonly cutTarget: Pos | undefined
  readonly settled: boolean
  readonly entitiesSettled: boolean
}

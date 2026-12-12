import type { Box, EntityKind, EntityState, FluidState, NewEntity, Vec3 } from "../entity/types"
import { SimError } from "../errors"
import {
  type ActionType,
  type BlockEventFailure,
  type Dir,
  type Fluid,
  type ItemStack,
  type NcCallSite,
  type PickSite,
  type Pos,
  type Priority,
  type SampleSite,
  type TransferMode,
} from "../wire"
import { type Material, type MaterialBlock, materialBlocks } from "./materials"

export type StateId = number
export const AIR: StateId = 0

/** World height of the 1.20.1 overworld: `getBottomY()` and `getTopY()`. */
export const WORLD_MIN_Y = -64
export const WORLD_TOP_Y = 320

/** Which of FULL, CENTER and RIGID a dynamic support face covers. */
export const FaceSupport = { full: 1, center: 2, rigid: 4, all: 7 } as const

export type UseResult = "CONSUME" | "PASS"

/** Live container slots in block-entity order; empty slots are null. */
export type Inventory = readonly (ItemStack | null)[]

/** `PistonBlockEntity` fields; progress is in half blocks, so 0, 1, 2 stand for 0, 0.5, 1. */
export interface PistonMotion {
  readonly pushed: StateId
  readonly facing: Dir
  readonly extending: boolean
  readonly source: boolean
  progress: 0 | 1 | 2
  lastProgress: 0 | 1 | 2
  /** Absolute game time of the last ticker run; `null` before the first one. */
  savedWorldTime: number | null
}

/** `HopperBlockEntity` timing fields; `lastTickTime` is absolute local time, `null` before the first tick. */
export interface HopperTimer {
  readonly cooldown: number
  readonly lastTickTime: number | null
}

/** `AbstractFurnaceBlockEntity` timing fields. */
export interface FurnaceTimer {
  readonly burnTime: number
  readonly fuelTime: number
  readonly cookTime: number
  readonly cookTimeTotal: number
}

export const CARPET_RULES = [
  "hopperCounters",
  "hopperCountersUnlimitedSpeed",
  "hopperNoItemCost",
  "dispenserNoItemCost",
  "dropperNoItemCost",
  "explosionNoBlockDamage",
  /** Not a carpet rule: the simulator records no torch turn-offs, so torches never burn out. */
  "redstoneTorchNoBurnout",
  /** Not a carpet rule: non-persistent leaves never decay on a random tick. */
  "leavesNoDecay",
] as const
export type CarpetRule = (typeof CARPET_RULES)[number]
export type CarpetRules = Readonly<Record<CarpetRule, boolean>>

export const GAME_RULES = ["doTileDrops", "randomTickSpeed"] as const
export interface GameRules {
  doTileDrops: boolean
  /** Vanilla `randomTickSpeed`; `0` disables random ticks. */
  randomTickSpeed: number
}

/** Block drops are off unless the interaction file turns them on: items take thousands of ticks to settle. */
export const DEFAULT_GAME_RULES: Readonly<GameRules> = { doTileDrops: false, randomTickSpeed: 3 }

/** `net.minecraft.util.math.random.CheckedRandom`: Java's 48-bit LCG and its bounded draws. */
export interface JavaRandom {
  nextInt(bound: number): number
  nextFloat(): number
  nextDouble(): number
  nextBoolean(): boolean
  /**
   * Threshold-only draws: `nextInt(bound) < below`, `nextFloat() < p`, `nextDouble() < p`.
   * Ported code must use these whenever a draw only feeds a comparison, so a sampler can draw
   * the outcome with the exact vanilla probability instead of quantizing the value.
   */
  nextIntBelow(bound: number, below: number): boolean
  nextFloatBelow(p: number): boolean
  nextDoubleBelow(p: number): boolean
}

/**
 * The world surface a rule may touch. Rules never mutate world storage directly, so every
 * write, notification and schedule request goes through the recorded vanilla paths.
 */
export interface RuleWorld {
  readonly states: StateTable
  getState(pos: Pos): StateId
  isSideSolidFullSquare(pos: Pos, face: Dir, state?: StateId): boolean
  /** `Block.isFaceFullSquare(state.getCollisionShape(...), face)`; the floor below the domain counts as a full top face. */
  isCollisionFaceFullSquare(pos: Pos, face: Dir): boolean
  /** `AbstractBlockState#isSolid` (legacy `solid` flag) of the block at `pos`. */
  isSolid(pos: Pos): boolean
  sideCoversSmallSquare(pos: Pos, face: Dir): boolean
  /** `Block#hasTopRim`: rigid coverage of the perimeter of the top face. */
  hasTopRim(pos: Pos): boolean
  /** `World#getTime`, local to the track. */
  getTime(): number
  /** `ServerWorld#isInBlockTick`: true while scheduled ticks and block events run. */
  isInBlockTick(): boolean
  setBlockState(pos: Pos, state: StateId, flags: number, maxUpdateDepth?: number): boolean
  breakBlock(pos: Pos, drop: boolean, maxUpdateDepth: number): boolean
  removeBlock(pos: Pos, moved: boolean): boolean
  updateNeighborsAlways(core: Pos, sourceType: BlockType, callSite?: NcCallSite): void
  updateNeighborsExcept(core: Pos, sourceType: BlockType, except: Dir): void
  updateNeighbor(target: Pos, sourceType: BlockType, sourcePos: Pos): void
  /** `World#updateNeighbor(state, pos, sourceBlock, sourcePos, notify)`: a `StatefulEntry` that responds as `state`. */
  updateNeighborWithState(
    state: StateId,
    target: Pos,
    sourceType: BlockType,
    sourcePos: Pos,
    notify: boolean,
  ): void
  /** One queued PP to `target`; `direction` points from `target` toward `neighborPos`. */
  replaceWithStateForNeighborUpdate(
    direction: Dir,
    neighborState: StateId,
    target: Pos,
    neighborPos: Pos,
    flags: number,
    maxUpdateDepth: number,
  ): void
  /** `AbstractBlockState#updateNeighbors(world, pos, flags, depth)`: the six queued PP of `state`. */
  updateShapes(pos: Pos, state: StateId, flags: number, maxUpdateDepth: number): void
  scheduleBlockTick(pos: Pos, type: BlockType, delay: number, priority?: Priority): void
  isQueued(pos: Pos, type: BlockType): boolean
  isTicking(pos: Pos, type: BlockType): boolean
  /** `WorldAccess#scheduleFluidTick` at `NORMAL` priority; shares the sub-tick counter with block ticks. */
  scheduleFluidTick(pos: Pos, fluid: Fluid, delay: number): void
  addBlockEvent(pos: Pos, type: BlockType, eventType: number, data: number): void
  emitNoteParticle(pos: Pos, note: number): void
  /** Comparator block entity `OutputSignal`; 0 when the cell has none. */
  getComparatorOutput(pos: Pos): number
  setComparatorOutput(pos: Pos, value: number): void
  getInventory(pos: Pos): Inventory | undefined
  writeInventorySlot(pos: Pos, slot: number, stack: ItemStack | null): void
  updateComparators(pos: Pos, sourceType: BlockType): void
  /**
   * One enumerated vanilla draw at `pos`. `weights` sum to 1; a single weight returns 0 without
   * branching. The graph builder decides the outcome; rules only act on it.
   */
  pick(site: PickSite, pos: Pos, weights: readonly number[]): number
  /** The draw stream for one sampled site (e.g. a whole tree); the graph builder seeds it. */
  sample(site: SampleSite, pos: Pos): JavaRandom
  /** Carpet rules declared by the interaction file; all false is vanilla. */
  readonly carpet: CarpetRules
  /** Vanilla game rules declared by the interaction file; defaults are vanilla. */
  readonly gamerules: GameRules
  /** `World#getLightLevel(pos)` (sky light after ambient darkness, max with block light), the same at every position. */
  readonly lightLevel: number
  /** `BlockEntity#markDirty`: `updateComparators` with the cell's current block; air does nothing. */
  markDirty(pos: Pos): void
  getHopperTimer(pos: Pos): HopperTimer
  setHopperTimer(pos: Pos, timer: HopperTimer): void
  getFurnaceTimer(pos: Pos): FurnaceTimer
  setFurnaceTimer(pos: Pos, timer: FurnaceTimer): void
  /** Opens a `transfer.begin` scope; inventory writes and comparator updates until `endTransfer` nest in it. */
  beginTransfer(mode: TransferMode, source: Pos, target: Pos): void
  endTransfer(moved: ItemStack | null): void
  /** Opens a `explosion.begin` scope; block writes and entity spawns/removals until `endExplosion` nest in it. */
  beginExplosion(origin: Vec3, power: number): void
  endExplosion(): void
  /** Logs `counter.add`; counter totals never enter the world state. */
  addToCounter(color: string, item: ItemStack): void
  /** Logs `dispense {slot}` for the slot `chooseNonEmptySlot` returned; -1 when the inventory is empty. */
  logDispense(pos: Pos, slot: number): void
  /**
   * One direct PP (`pp.call` mode `direct`): `getStateForNeighborUpdate` of `state` as if at
   * `target`, not queued and not written; `direction` points from `target` toward `neighborPos`.
   */
  directNeighborUpdate(
    target: Pos,
    state: StateId,
    direction: Dir,
    neighborState: StateId,
    neighborPos: Pos,
  ): StateId
  pruneBurnouts(): void
  isBurnedOut(pos: Pos, addNew: boolean): boolean
  logBurnout(pos: Pos): void
  /** The live `PistonBlockEntity` at `pos`, or `null`. */
  getPiston(pos: Pos): Readonly<PistonMotion> | null
  /** `World#addBlockEntity` of a new piston block entity; `pos` must hold a moving piston. */
  addPiston(
    pos: Pos,
    motion: Pick<PistonMotion, "pushed" | "facing" | "extending" | "source">,
  ): void
  /** `PistonBlockEntity#finish` on the live block entity at `pos`, if any. */
  finishPiston(pos: Pos): void
  /**
   * Live entities of the given kinds whose box intersects `box`, in vanilla query order
   * (`SectionedEntityCache#forEachInBox`: section order, then insertion order in the section).
   */
  entitiesInBox(box: Box, kinds: readonly EntityKind[]): EntityState[]
  /** `ServerWorld#spawnEntity`: appended to the tick list (ticks from the next entity phase). */
  spawnEntity(entity: NewEntity): EntityState
  /** `Entity#discard`. */
  removeEntity(entity: EntityState): void
  /** `Entity#isRemoved`: the entity was discarded (or never spawned in this world). */
  isRemoved(entity: EntityState): boolean
  /** Call after changing an entity's `pos`; moves it to the end of its new section if it changed. */
  updateEntitySection(entity: EntityState): void
  /**
   * World-space collision boxes of the block at `pos` (moving pistons from their block entity).
   * `entity` is the `EntityShapeContext`; `null` is `ShapeContext.absent()`.
   */
  collisionBoxes(pos: Pos, entity: EntityState | null): readonly Box[]
  /** The fluid at `pos` (water only): level 1..8 and the `falling` flag, or `null`. */
  fluidAt(pos: Pos): FluidState | null
  /** Logs `entity.merge` (`ItemEntity#merge`): `count` items moved from `source` into `target`. */
  logEntityMerge(target: EntityState, source: EntityState, count: number): void
}

/** Vanilla callbacks. Absent members take the `AbstractBlock` default (no effect, state kept). */
export interface BlockBehavior {
  onUse?(w: RuleWorld, pos: Pos, state: StateId): UseResult
  /** Why a declared action may not run on this state, or `null`; mirrors `E_ACTION_TARGET` reasons. */
  checkAction?(w: RuleWorld, pos: Pos, state: StateId): string | null
  /**
   * Why the simulator cannot load this state (no support, unsupported mechanism), or `null`. States
   * that disagree with their neighbors or inputs load as saved and stay until an update reaches them.
   */
  checkCold?(w: RuleWorld, pos: Pos, state: StateId): string | null
  neighborUpdate?(
    w: RuleWorld,
    pos: Pos,
    state: StateId,
    sourceType: BlockType,
    sourcePos: Pos,
    notify: boolean,
  ): void
  getStateForNeighborUpdate?(
    w: RuleWorld,
    pos: Pos,
    state: StateId,
    direction: Dir,
    neighborState: StateId,
    neighborPos: Pos,
  ): StateId
  scheduledTick?(w: RuleWorld, pos: Pos, state: StateId): void
  onSyncedBlockEvent?(
    w: RuleWorld,
    pos: Pos,
    state: StateId,
    eventType: number,
    data: number,
  ): true | BlockEventFailure
  onStateReplaced?(w: RuleWorld, pos: Pos, state: StateId, newState: StateId, moved: boolean): void
  onBlockAdded?(w: RuleWorld, pos: Pos, state: StateId, oldState: StateId, moved: boolean): void
  /** `Block#onDestroyedByExplosion`, using the explosion's random stream. */
  onDestroyedByExplosion?(w: RuleWorld, pos: Pos, random: JavaRandom): void
  prepare?(w: RuleWorld, pos: Pos, state: StateId, flags: number, maxUpdateDepth: number): void
  /** Face support for a moving piston, whose shape depends on its block entity. */
  sideShape?(w: RuleWorld, pos: Pos, state: StateId, face: Dir): number
  /** `getWeakRedstonePower`; `direction` points from the receiver toward this block. */
  weakPower?(w: RuleWorld, pos: Pos, state: StateId, direction: Dir): number
  /** `getStrongRedstonePower`; `direction` points from the receiver toward this block. */
  strongPower?(w: RuleWorld, pos: Pos, state: StateId, direction: Dir): number
  /** `getComparatorOutput`; present only on blocks with `hasComparatorOutput`. */
  comparatorOutput?(w: RuleWorld, pos: Pos, state: StateId): number
  /** `BlockEntityTicker#tick`, run in the block-entity phase in ticker-list order. */
  tick?(w: RuleWorld, pos: Pos, state: StateId): void
  /**
   * Probability that one random tick of this state changes the world, with light assumed bright;
   * 0 or absent means the state never takes part in random ticks.
   */
  randomTickChance?(w: RuleWorld, pos: Pos, state: StateId): number
  /** `randomTick`, called only for the outcome that changes the world (the chance is already taken). */
  randomTick?(w: RuleWorld, pos: Pos, state: StateId): void
  /** `onEntityCollision`, from `Entity#checkBlockCollision` after a move (cobweb, hopper, detector rail). */
  onEntityCollision?(w: RuleWorld, pos: Pos, state: StateId, entity: EntityState): void
  /** `onLandedUpon` when `fallDistance > 0`; absent = default (fall damage only, no effect here). */
  onLandedUpon?(w: RuleWorld, pos: Pos, state: StateId, entity: EntityState): void
  /** `onEntityLand`; absent = default (vertical velocity set to 0). */
  onEntityLand?(w: RuleWorld, entity: EntityState): void
  /** `onSteppedOn` while the entity is on ground. */
  onSteppedOn?(w: RuleWorld, pos: Pos, state: StateId, entity: EntityState): void
  /**
   * `getCollisionShape` for shapes that depend on the entity (`null` = absent context), as
   * block-local boxes; absent = the dumped absent-context shape.
   */
  collisionShape?(
    w: RuleWorld,
    pos: Pos,
    state: StateId,
    entity: EntityState | null,
  ): readonly Box[]
  /**
   * `AbstractBlock#canPlaceAt` for a bot placement. Absent means a bot cannot place this block
   * (compile reports `E_UNSUPPORTED_MECHANISM`), not the vanilla default `true`.
   */
  canPlaceAt?(w: RuleWorld, pos: Pos, state: StateId): boolean
}

export interface BlockTypeDef {
  id: string
  behavior?: BlockBehavior
  /** The author action this block accepts, if any. */
  action?: ActionType
  /**
   * Block entity data the engine keeps for this type; `ticker` names the timer it carries.
   * `"inert"` is a block entity with no simulated data (banner, sign, ender chest): import
   * accepts and drops its NBT, and pistons still cannot move it.
   */
  blockEntity?: "comparator" | "inert" | { inventorySize: number; ticker?: "hopper" | "furnace" }
}

export interface BlockType extends Required<Omit<BlockTypeDef, "action" | "blockEntity">> {
  readonly index: number
  readonly properties: MaterialBlock["properties"]
  readonly materials: MaterialBlock
  readonly automatic: boolean
  readonly action: ActionType | null
  readonly blockEntity: NonNullable<BlockTypeDef["blockEntity"]> | null
}

export interface StateDef {
  readonly id: StateId
  readonly type: BlockType
  readonly material: Material
  readonly props: Readonly<Record<string, string>>
  /** Wire form: registry ID plus sorted full properties. */
  readonly name: string
}

/** Interns block states. Numeric IDs are build-local and never enter canonical bytes. */
export class StateTable {
  private readonly defs: StateDef[] = []
  private readonly byName = new Map<string, StateId>()

  constructor(readonly ruleset: Ruleset) {
    this.intern(ruleset.type("minecraft:air")!, {})
  }

  get(id: StateId): StateDef {
    return this.defs[id]!
  }

  intern(type: BlockType, props: Record<string, string>): StateId {
    const sorted = Object.keys(type.properties)
    if (Object.keys(props).length !== sorted.length) {
      throw new SimError("E_ENGINE_FAULT", `invalid state for ${type.id}`, { props })
    }
    let stateIndex = 0
    for (const key of sorted) {
      const values = type.properties[key]!
      const index = values.indexOf(props[key]!)
      if (index === -1) {
        throw new SimError("E_ENGINE_FAULT", `invalid state for ${type.id}`, { props })
      }
      stateIndex = stateIndex * values.length + index
    }
    const name = sorted.length
      ? `${type.id}[${sorted.map((k) => `${k}=${props[k]}`).join(",")}]`
      : type.id
    const known = this.byName.get(name)
    if (known !== undefined) return known
    const id = this.defs.length
    const material = type.materials.palette[type.materials.states[stateIndex]!]!
    this.defs.push({
      id,
      type,
      material,
      props: Object.fromEntries(sorted.map((k) => [k, props[k]!])),
      name,
    })
    this.byName.set(name, id)
    return id
  }

  /** `Block#getDefaultState`. */
  defaultState(type: BlockType): StateId {
    const props: Record<string, string> = {}
    let rest = type.materials.defaultState
    for (const key of Object.keys(type.properties).toReversed()) {
      const values = type.properties[key]!
      props[key] = values[rest % values.length]!
      rest = Math.floor(rest / values.length)
    }
    return this.intern(type, props)
  }

  /** Parses a wire state string produced by this table. */
  parse(name: string): StateId {
    const known = this.byName.get(name)
    if (known !== undefined) return known
    const match = /^([^[]+)(?:\[(.*)\])?$/.exec(name)
    const type = match && this.ruleset.type(match[1]!)
    if (!type) throw new SimError("E_ENGINE_FAULT", `unknown state ${name}`)
    const props = Object.fromEntries(
      (match[2] ? match[2].split(",") : []).map((kv) => kv.split("=")),
    )
    return this.intern(type, props)
  }

  with(id: StateId, property: string, value: string): StateId {
    const def = this.get(id)
    return def.props[property] === value
      ? id
      : this.intern(def.type, { ...def.props, [property]: value })
  }

  prop(id: StateId, property: string): string {
    return this.get(id).props[property]!
  }

  typeOf(id: StateId): BlockType {
    return this.get(id).type
  }
}

export class Ruleset {
  private readonly types = new Map<string, BlockType>()
  private readonly byIndex: BlockType[] = []

  constructor(defs: readonly BlockTypeDef[]) {
    for (const def of [{ id: "minecraft:air" }, ...defs]) {
      if (this.types.has(def.id)) throw new Error(`duplicate block ${def.id}`)
      const materials = materialBlocks[def.id]!
      const type: BlockType = {
        id: def.id,
        index: this.byIndex.length,
        properties: materials.properties,
        materials,
        automatic: def.behavior === undefined && def.blockEntity === undefined,
        behavior: def.behavior ?? {},
        action: def.action ?? null,
        blockEntity: def.blockEntity ?? null,
      }
      this.types.set(def.id, type)
      this.byIndex.push(type)
    }
  }

  typeAt(index: number): BlockType {
    return this.byIndex[index]!
  }

  type(id: string): BlockType | undefined {
    return this.types.get(id)
  }

  get typeCount(): number {
    return this.types.size
  }
}

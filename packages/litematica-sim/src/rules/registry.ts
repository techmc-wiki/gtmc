import { createHash } from "node:crypto"

import { SimError } from "../errors"
import { type ActionType, canonicalJson, type Dir, type Pos, type Priority } from "../wire"

export type StateId = number
export const AIR: StateId = 0

/** World height of the 1.20.1 overworld: `getBottomY()` and `getTopY()`. */
export const WORLD_MIN_Y = -64
export const WORLD_TOP_Y = 320

/** `PistonBehavior`. */
export type PistonBehavior = "normal" | "destroy" | "block" | "push_only"

/**
 * How much of one face `getSidesShape` covers: the whole square (`isSideSolidFullSquare`),
 * only the small center square (`sideCoversSmallSquare`), or neither.
 */
export type FaceShape = "full" | "center" | "none"

/** Static material predicates. Each is a distinct vanilla query; do not merge them. */
export interface Material {
  readonly isAir: boolean
  /** `isSideSolidFullSquare` on every face (full-cube collision); `sideShape` overrides it. */
  readonly fullSquare: boolean
  /** `isSolidBlock`: conducts redstone. */
  readonly solidBlock: boolean
  /** `AbstractBlockState#getInstrument`, read by note blocks above or below. */
  readonly instrument: string
  /** Absent means vanilla's `Settings` default, `NORMAL`. */
  readonly pistonBehavior?: PistonBehavior
}

export type UseResult = "CONSUME" | "PASS"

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

/** The face shape of `state` as if it stood at `pos`. */
export function faceShape(
  w: RuleWorld,
  pos: Pos,
  state: StateId,
  face: Dir,
  collision = false,
): FaceShape {
  const type = w.states.typeOf(state)
  const behavior = type.behavior
  return (
    (collision ? behavior.collisionSideShape?.(w, pos, state, face) : undefined) ??
    behavior.sideShape?.(w, pos, state, face) ??
    (type.material.fullSquare ? "full" : "none")
  )
}

/**
 * The world surface a rule may touch. Rules never reach the containers directly, so every
 * write, notification and schedule request goes through the recorded vanilla paths.
 */
export interface RuleWorld {
  readonly states: StateTable
  getState(pos: Pos): StateId
  isSideSolidFullSquare(pos: Pos, face: Dir): boolean
  sideCoversSmallSquare(pos: Pos, face: Dir): boolean
  /** `Block#hasTopRim`: rigid coverage of the perimeter of the top face. */
  hasTopRim(pos: Pos): boolean
  /** `World#getTime`, local to the track. */
  getTime(): number
  /** `ServerWorld#isInBlockTick`: true while scheduled ticks and block events run. */
  isInBlockTick(): boolean
  setBlockState(pos: Pos, state: StateId, flags: number, maxUpdateDepth?: number): boolean
  breakBlock(pos: Pos, maxUpdateDepth: number): boolean
  removeBlock(pos: Pos, moved: boolean): boolean
  updateNeighborsAlways(core: Pos, sourceType: BlockType): void
  updateNeighborsExcept(core: Pos, sourceType: BlockType, except: Dir): void
  updateNeighbor(target: Pos, sourceType: BlockType, sourcePos: Pos): void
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
  addBlockEvent(pos: Pos, type: BlockType, eventType: number, data: number): void
  emitNoteParticle(pos: Pos, note: number): void
  /** Comparator block entity `OutputSignal`; 0 when the cell has none. */
  getComparatorOutput(pos: Pos): number
  setComparatorOutput(pos: Pos, value: number): void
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
}

/** Vanilla callbacks. Absent members take the `AbstractBlock` default (no effect, state kept). */
export interface BlockBehavior {
  onUse?(w: RuleWorld, pos: Pos, state: StateId): UseResult
  /** Why a declared action may not run on this state, or `null`; mirrors `E_ACTION_TARGET` reasons. */
  checkAction?(w: RuleWorld, pos: Pos, state: StateId): string | null
  /** Why this state is not a verifiable cold (settled) state, or `null`. */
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
  ): boolean
  onStateReplaced?(w: RuleWorld, pos: Pos, state: StateId, newState: StateId, moved: boolean): void
  onBlockAdded?(w: RuleWorld, pos: Pos, state: StateId, oldState: StateId, moved: boolean): void
  prepare?(w: RuleWorld, pos: Pos, state: StateId, flags: number, maxUpdateDepth: number): void
  /** Coverage of one face for blocks whose shape depends on state or block entity data. */
  sideShape?(w: RuleWorld, pos: Pos, state: StateId, face: Dir): FaceShape
  /** `getCollisionShape` face coverage, when it differs from `getSidesShape`. */
  collisionSideShape?(w: RuleWorld, pos: Pos, state: StateId, face: Dir): FaceShape
  /** `emitsRedstonePower`. */
  emitsPower?(w: RuleWorld, state: StateId): boolean
  /** `getWeakRedstonePower`; `direction` points from the receiver toward this block. */
  weakPower?(w: RuleWorld, pos: Pos, state: StateId, direction: Dir): number
  /** `getStrongRedstonePower`; `direction` points from the receiver toward this block. */
  strongPower?(w: RuleWorld, pos: Pos, state: StateId, direction: Dir): number
  /** `getComparatorOutput`; present only on blocks with `hasComparatorOutput`. */
  comparatorOutput?(w: RuleWorld, pos: Pos, state: StateId): number
}

export interface BlockTypeDef {
  id: string
  /** Property name → allowed values, in any order. */
  properties?: Record<string, readonly string[]>
  material: Material
  behavior?: BlockBehavior
  /** The author action this block accepts, if any. */
  action?: ActionType
  /** Block entity data the engine keeps for this type. */
  blockEntity?: "comparator"
}

export interface BlockType extends Required<Omit<BlockTypeDef, "action" | "blockEntity">> {
  readonly index: number
  readonly action: ActionType | null
  readonly blockEntity: "comparator" | null
}

export interface StateDef {
  readonly id: StateId
  readonly type: BlockType
  readonly props: Readonly<Record<string, string>>
  /** Wire form: registry ID plus sorted full properties. */
  readonly name: string
}

const AIR_TYPE: BlockTypeDef = {
  id: "minecraft:air",
  material: { isAir: true, fullSquare: false, solidBlock: false, instrument: "harp" },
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
    const keys = Object.keys(type.properties)
    if (
      Object.keys(props).length !== keys.length ||
      keys.some((k) => !type.properties[k]!.includes(props[k]!))
    ) {
      throw new SimError("E_ENGINE_FAULT", `invalid state for ${type.id}`, { props })
    }
    const sorted = keys.toSorted()
    const name = sorted.length
      ? `${type.id}[${sorted.map((k) => `${k}=${props[k]}`).join(",")}]`
      : type.id
    const known = this.byName.get(name)
    if (known !== undefined) return known
    const id = this.defs.length
    this.defs.push({ id, type, props: Object.fromEntries(sorted.map((k) => [k, props[k]!])), name })
    this.byName.set(name, id)
    return id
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
  /** Content fingerprint over block IDs, properties and the world profile. */
  readonly fingerprint: string

  /**
   * @param revision Bump whenever a behavior changes; behaviors are code, so the fingerprint
   * cannot see them otherwise.
   */
  constructor(defs: readonly BlockTypeDef[], revision: number) {
    for (const def of [AIR_TYPE, ...defs]) {
      if (this.types.has(def.id)) throw new Error(`duplicate block ${def.id}`)
      const type: BlockType = {
        id: def.id,
        index: this.byIndex.length,
        properties: def.properties ?? {},
        material: def.material,
        behavior: def.behavior ?? {},
        action: def.action ?? null,
        blockEntity: def.blockEntity ?? null,
      }
      this.types.set(def.id, type)
      this.byIndex.push(type)
    }
    const profile = {
      revision,
      minecraft: "1.20.1",
      world: { minY: WORLD_MIN_Y, maxY: WORLD_TOP_Y, xz: 30_000_000 },
      blocks: [...this.types.values()].map((t) => [t.id, t.properties, t.material, t.action]),
    }
    this.fingerprint = `r1-${createHash("sha256").update(canonicalJson(profile)).digest("hex").slice(0, 16)}`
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

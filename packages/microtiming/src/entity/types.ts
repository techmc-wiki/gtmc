import type { StateId } from "../rules/registry"
import type { ItemStack, Pos } from "../wire"

export type Vec3 = readonly [x: number, y: number, z: number]
/** Axis-aligned box in world coordinates: `[minX, minY, minZ, maxX, maxY, maxZ]`. */
export type Box = readonly [number, number, number, number, number, number]
/** Static water at a block: `level` 1..8 (8 = source / full) and the `falling` flag. */
export type FluidState = readonly [level: number, falling: boolean]

export const ENTITY_KINDS = [
  "item",
  "minecart",
  "hopper_minecart",
  "tnt",
  "obstacle",
  "falling_block",
] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

/** Entity width and height (`EntityType#getDimensions`). */
export const ENTITY_SIZE = {
  item: [0.25, 0.25],
  minecart: [0.98, 0.7],
  hopper_minecart: [0.98, 0.7],
  tnt: [0.98, 0.98],
  falling_block: [0.98, 0.98],
} as const satisfies Record<Exclude<EntityKind, "obstacle">, readonly [number, number]>

interface Moving {
  pos: Vec3
  vel: Vec3
  onGround: boolean
  /** Java `float`. */
  fallDistance: number
  /** Pending `Entity#movementMultiplier` (cobweb), consumed by the next `move`. */
  slow: Vec3 | null
  /** Runtime network id modulo 4; absolute ids never repeat, so state keeps only this. */
  idMod4: number
  /** `Entity#supportingBlockPos` (`null` = empty Optional). */
  supportingBlock: readonly [number, number, number] | null
  /** `Entity#forceUpdateSupportingBlockPos`. */
  forceSupportUpdate: boolean
  /** `Entity#touchingWater`: the latest result from `checkWaterState`. */
  touchingWater: boolean
  /** `Entity#fireTicks`: NBT `Fire`; `-getBurningDuration()` after a dry move without fire. */
  fireTicks: number
}

/**
 * Live entity state. Logic mutates these objects in place; the world snapshots them for
 * checkpoints, identity and track frames.
 */
export type EntityState =
  | (Moving & {
      kind: "item"
      stack: ItemStack
      health: number
      pickupDelay: number
      /** Base `Entity#age` modulo 40 (merge cadence 2/40, move cadence `(age + id) % 4`). */
      ageMod40: number
      /** Finite despawn clock, present only in live sessions. */
      itemAge?: number
      /** `itemAge == -32768` (never despawns, never merges). */
      infiniteAge: boolean
    })
  | (Moving & {
      kind: "minecart"
      yaw: number
      yawFlipped: boolean
      wobble: number
    })
  | (Moving & {
      kind: "hopper_minecart"
      yaw: number
      yawFlipped: boolean
      wobble: number
      items: (ItemStack | null)[]
      enabled: boolean
    })
  | (Moving & { kind: "tnt"; fuse: number })
  /** An unsupported collidable entity (boat) kept as a fixed collision box; never ticks. */
  | { kind: "obstacle"; id: string; box: Box }
  | (Moving & {
      kind: "falling_block"
      /** `FallingBlockEntity#block`. */
      block: StateId
      /** `FallingBlockEntity#timeFalling`. */
      time: number
      /** `FallingBlockEntity#dropItem`. */
      dropItem: boolean
    })

/** An entity about to be spawned; the world assigns `idMod4`. */
export type NewEntity = EntityState extends infer E
  ? E extends { idMod4: number }
    ? Omit<E, "idMod4">
    : never
  : never

/** Carpet `/player <name> use once|continuous|interval <ticks>`. */
export type BotUse = { kind: "once" } | { kind: "continuous" } | { kind: "interval"; ticks: number }
/** When a bot acts: the entity phase in tick-list order (carpet), or between ticks after clicks. */
export type BotStage = "entity" | "playerAction"
/** Holds when the block at `at` has every listed property value. */
export interface BotCondition {
  readonly at: Pos
  readonly props: readonly (readonly [key: string, value: string])[]
}
/** A resolved bot (`SimContext.bots`): places `state` at the first placeable `at` while `when` holds. */
export interface BotSpec {
  readonly id: string
  readonly stage: BotStage
  readonly use: BotUse
  readonly state: StateId
  readonly at: readonly Pos[]
  readonly when: readonly BotCondition[]
  /** Ticks in which every `when` condition holds that pass before the bot starts using. */
  readonly delay: number
}

/**
 * The `use` action counters of a carpet fake player (`EntityPlayerActionPack`): `next` is
 * `Action#next`, `cooldown` is `itemUseCooldown`, `done` is a finished `once`. `wait` counts down
 * `BotSpec.delay` while `when` holds and resets when it fails. `bot` indexes `SimContext.bots`.
 * Bots share the entity tick list but have no position, box or section.
 */
export type BotState = {
  kind: "bot"
  bot: number
  next: number
  cooldown: number
  done: boolean
  wait: number
}

/** One entity in a track frame. `key` is stable within one track, not across tracks. */
export type EntitySnapshot = {
  key: number
  kind: EntityKind
  pos: Vec3
  item?: ItemStack
}

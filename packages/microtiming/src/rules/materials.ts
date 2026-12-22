import type { Box, FluidState } from "../entity/types"
import type { Dir } from "../wire"
import table from "./data/materials-1.20.1.json" with { type: "json" }

export const MaterialFlag = {
  solidBlock: 1 << 0,
  blockEntity: 1 << 1,
  air: 1 << 2,
  emitsPower: 1 << 3,
  comparatorOutput: 1 << 4,
  randomTicks: 1 << 5,
  fallingBlock: 1 << 6,
  /** The block implements `Waterloggable` (`FluidFillable`); `waterlogged` is the current state. */
  waterloggable: 1 << 7,
  waterlogged: 1 << 8,
  blocksMovement: 1 << 9,
  /** `AbstractBlockState#isSolid`, the legacy `solid` flag (banner and sign support). */
  solid: 1 << 10,
  replaceable: 1 << 11,
  liquid: 1 << 12,
} as const

export const MaterialField = {
  flags: 0,
  fullFaces: 1,
  centerFaces: 2,
  rigidFaces: 3,
  pistonBehavior: 4,
  hardness: 5,
  instrument: 6,
  collisionFullFaces: 7,
  collisionCenterFaces: 8,
  collisionRigidFaces: 9,
  wallCoverage: 10,
  collision: 11,
  fluid: 12,
} as const

/** One dumped row; the table stores the collision shape as an index. */
type MaterialRow<Collision> = readonly [
  flags: number,
  fullFaces: number,
  centerFaces: number,
  rigidFaces: number,
  pistonBehavior: "NORMAL" | "DESTROY" | "BLOCK" | "IGNORE" | "PUSH_ONLY",
  hardness: number,
  instrument: string,
  collisionFullFaces: number,
  collisionCenterFaces: number,
  collisionRigidFaces: number,
  wallCoverage: number,
  /** `getCollisionShape(EmptyBlockView, origin, absent context)`: one block-local box per occupied voxel cell of the shape grid. */
  collision: Collision,
  /** `getFluidState()` for water (lava is not simulated and dumps as `null`). */
  fluid: FluidState | null,
]
export type Material = MaterialRow<readonly Box[]>

export interface MaterialBlock {
  readonly properties: Readonly<Record<string, readonly string[]>>
  /** Index of the default state in `states` (`Block#getDefaultState`), first property most significant. */
  readonly defaultState: number
  readonly palette: readonly Material[]
  readonly states: readonly number[]
  readonly overrides: Readonly<Record<string, string>>
  /** `Block#getSlipperiness`, Java `float`. */
  readonly slipperiness: number
  /** `Block#getVelocityMultiplier`, Java `float`. */
  readonly velocityMultiplier: number
  /** `Block#getBlastResistance`, Java `float`. */
  readonly blastResistance: number
  /** `Block#getLootTableId` (e.g. `minecraft:blocks/stone`); `null` for the empty table. */
  readonly lootTable: string | null
}

export type CookingType = "smelting" | "smoking" | "blasting"
type CookingRecipe = { result: string; cookTime: number }

export interface MaterialData {
  directions: Dir[]
  blockTags: Record<
    `minecraft:${
      | "fences"
      | "wooden_fences"
      | "walls"
      | "wall_post_override"
      | "logs"
      | "shulker_boxes"
      | "dirt"
      | "replaceable_by_trees"
      | "flowers"
      | "leaves"
      | "saplings"
      | "fall_damage_resetting"
      | "snow"
      | "soul_fire_base_blocks"
      | "fire"}`,
    string[]
  >
  itemMaxCounts: Record<string, number>
  specialDispenseItems: string[]
  fireproofItems: string[]
  fuelTimes: Record<string, number>
  compostChances: Record<string, number>
  cookingRecipes: Record<CookingType, Record<string, CookingRecipe>>
  collisions: Box[][]
  /** Distinct rows of all blocks; `collision` indexes `collisions`. */
  materials: MaterialRow<number>[]
  /** `palette` indexes `materials`. */
  blocks: Record<string, Omit<MaterialBlock, "palette"> & { palette: number[] }>
}

const materials = table.materials.map(
  ([
    flags,
    fullFaces,
    centerFaces,
    rigidFaces,
    pistonBehavior,
    hardness,
    instrument,
    collisionFullFaces,
    collisionCenterFaces,
    collisionRigidFaces,
    wallCoverage,
    collision,
    fluid,
  ]): Material => [
    flags,
    fullFaces,
    centerFaces,
    rigidFaces,
    pistonBehavior,
    hardness,
    instrument,
    collisionFullFaces,
    collisionCenterFaces,
    collisionRigidFaces,
    wallCoverage,
    table.collisions[collision]!,
    fluid,
  ],
)

export const materialBlocks: Record<string, MaterialBlock> = Object.fromEntries(
  Object.entries(table.blocks).map(([id, block]) => [
    id,
    { ...block, palette: block.palette.map((index) => materials[index]!) },
  ]),
)
export const itemMaxCounts = table.itemMaxCounts
export const specialDispenseItems = new Set(table.specialDispenseItems)
/** `Item#isFireproof`: item entities of these ignore fire and lava damage. */
export const fireproofItems: ReadonlySet<string> = new Set(table.fireproofItems)

export const blockTags = {
  fences: new Set(table.blockTags["minecraft:fences"]),
  woodenFences: new Set(table.blockTags["minecraft:wooden_fences"]),
  walls: new Set(table.blockTags["minecraft:walls"]),
  wallPostOverride: new Set(table.blockTags["minecraft:wall_post_override"]),
  logs: new Set(table.blockTags["minecraft:logs"]),
  shulkerBoxes: new Set(table.blockTags["minecraft:shulker_boxes"]),
  dirt: new Set(table.blockTags["minecraft:dirt"]),
  replaceableByTrees: new Set(table.blockTags["minecraft:replaceable_by_trees"]),
  flowers: new Set(table.blockTags["minecraft:flowers"]),
  leaves: new Set(table.blockTags["minecraft:leaves"]),
  saplings: new Set(table.blockTags["minecraft:saplings"]),
  fallDamageResetting: new Set(table.blockTags["minecraft:fall_damage_resetting"]),
  snow: new Set(table.blockTags["minecraft:snow"]),
  soulFireBase: new Set(table.blockTags["minecraft:soul_fire_base_blocks"]),
  fire: new Set(table.blockTags["minecraft:fire"]),
}
export const faceBit = Object.fromEntries(
  table.directions.map((dir, i) => [dir, 1 << i]),
) as Record<Dir, number>

export function fuelTime(item: string): number {
  return Object.hasOwn(table.fuelTimes, item) ? table.fuelTimes[item] : 0
}

export function compostChance(item: string): number {
  return Object.hasOwn(table.compostChances, item) ? table.compostChances[item] : -1
}

export function cookingRecipe(type: CookingType, item: string): CookingRecipe | null {
  const recipes = table.cookingRecipes[type]
  return Object.hasOwn(recipes, item) ? recipes[item] : null
}

export const NON_STATIC_FLAGS =
  MaterialFlag.blockEntity |
  MaterialFlag.emitsPower |
  MaterialFlag.comparatorOutput |
  MaterialFlag.randomTicks |
  MaterialFlag.fallingBlock

const NON_STATIC_HOOKS = [
  "getStateForNeighborUpdate",
  "neighborUpdate",
  "scheduledTick",
  "onSyncedBlockEvent",
  "onBlockAdded",
  "onStateReplaced",
  "prepare",
]

export const staticBlockIds = Object.keys(materialBlocks).filter((id) => {
  const block = materialBlocks[id]!
  return (
    !NON_STATIC_HOOKS.some((hook) => Object.hasOwn(block.overrides, hook)) &&
    block.palette.some(([flags]) => !(flags & NON_STATIC_FLAGS))
  )
})

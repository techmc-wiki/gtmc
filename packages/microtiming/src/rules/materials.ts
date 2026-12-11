import { readFileSync } from "node:fs"

import type { Box, FluidState } from "../entity/types"
import type { Dir } from "../wire"

export const MaterialFlag = {
  solidBlock: 1 << 0,
  blockEntity: 1 << 1,
  air: 1 << 2,
  emitsPower: 1 << 3,
  comparatorOutput: 1 << 4,
  randomTicks: 1 << 5,
  fallingBlock: 1 << 6,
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

export type Material = readonly [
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
  collision: readonly Box[],
  /** `getFluidState()` for water (lava is not simulated and dumps as `null`). */
  fluid: FluidState | null,
]

export interface MaterialBlock {
  readonly properties: Readonly<Record<string, readonly string[]>>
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

const source = readFileSync(new URL("./data/materials-1.20.1.json", import.meta.url), "utf8")
const table = JSON.parse(source) as {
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
  blocks: Record<string, MaterialBlock>
}

export const materialBlocks = table.blocks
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

// These IDs only schedule fluid ticks in getStateForNeighborUpdate.
const FLUID_TICK_ONLY_PP = new Set(
  [
    "chain",
    "light",
    "candle",
    "black_candle",
    "blue_candle",
    "brown_candle",
    "cyan_candle",
    "gray_candle",
    "green_candle",
    "light_blue_candle",
    "light_gray_candle",
    "lime_candle",
    "magenta_candle",
    "orange_candle",
    "pink_candle",
    "purple_candle",
    "red_candle",
    "white_candle",
    "yellow_candle",
    "acacia_slab",
    "andesite_slab",
    "bamboo_mosaic_slab",
    "bamboo_slab",
    "birch_slab",
    "blackstone_slab",
    "brick_slab",
    "cherry_slab",
    "cobbled_deepslate_slab",
    "cobblestone_slab",
    "crimson_slab",
    "cut_red_sandstone_slab",
    "cut_sandstone_slab",
    "dark_oak_slab",
    "dark_prismarine_slab",
    "deepslate_brick_slab",
    "deepslate_tile_slab",
    "diorite_slab",
    "end_stone_brick_slab",
    "granite_slab",
    "jungle_slab",
    "mangrove_slab",
    "mossy_cobblestone_slab",
    "mossy_stone_brick_slab",
    "mud_brick_slab",
    "nether_brick_slab",
    "oak_slab",
    "oxidized_cut_copper_slab",
    "petrified_oak_slab",
    "polished_andesite_slab",
    "polished_blackstone_brick_slab",
    "polished_blackstone_slab",
    "polished_deepslate_slab",
    "polished_diorite_slab",
    "polished_granite_slab",
    "prismarine_brick_slab",
    "prismarine_slab",
    "purpur_slab",
    "quartz_slab",
    "red_nether_brick_slab",
    "red_sandstone_slab",
    "sandstone_slab",
    "smooth_quartz_slab",
    "smooth_red_sandstone_slab",
    "smooth_sandstone_slab",
    "smooth_stone_slab",
    "spruce_slab",
    "stone_brick_slab",
    "stone_slab",
    "warped_slab",
    "waxed_cut_copper_slab",
    "waxed_exposed_cut_copper_slab",
    "waxed_oxidized_cut_copper_slab",
    "waxed_weathered_cut_copper_slab",
  ].map((id) => `minecraft:${id}`),
)

export const staticBlockIds = Object.keys(materialBlocks).filter((id) => {
  if (id === "minecraft:water") return true
  const block = materialBlocks[id]!
  return (
    !NON_STATIC_HOOKS.some(
      (hook) =>
        Object.hasOwn(block.overrides, hook) &&
        !(hook === "getStateForNeighborUpdate" && FLUID_TICK_ONLY_PP.has(id)),
    ) && block.palette.some(([flags]) => !(flags & NON_STATIC_FLAGS))
  )
})

import { expect, it } from "vite-plus/test"

import { lootTables } from "../src/rules/loot"
import {
  blockTags,
  compostChance,
  cookingRecipe,
  fuelTime,
  materialBlocks,
  MaterialField,
  MaterialFlag,
} from "../src/rules/materials"
import { Ruleset, StateTable } from "../src/rules/registry"

const states = new StateTable(
  new Ruleset(
    [
      "stone",
      "cobweb",
      "honey_block",
      "soul_sand",
      "oak_trapdoor",
      "hopper",
      "oak_stairs",
      "water",
      "lava",
      "oak_slab",
      "bamboo",
      "bamboo_sapling",
    ].map((id) => ({ id: `minecraft:${id}` })),
  ),
)
const material = (state: string) => states.get(states.parse(`minecraft:${state}`)).material
const collision = (state: string) => material(state)[MaterialField.collision]
const fluid = (state: string) => material(state)[MaterialField.fluid]
const blocksMovement = (state: string) =>
  (material(state)[MaterialField.flags] & MaterialFlag.blocksMovement) !== 0

it("loads vanilla fuel times with the non-flammable wood exclusion", () => {
  expect(fuelTime("minecraft:coal")).toBe(1600)
  expect(fuelTime("minecraft:lava_bucket")).toBe(20000)
  expect(fuelTime("minecraft:oak_planks")).toBe(300)
  expect(fuelTime("minecraft:crimson_planks")).toBe(0)
  expect(fuelTime("minecraft:stone")).toBe(0)
})

it("preserves Java float compost chances", () => {
  expect(compostChance("minecraft:oak_sapling")).toBe(Math.fround(0.3))
  expect(compostChance("minecraft:stone")).toBe(-1)
})

it("resolves tagged ingredients and selects the recipe for the requested cooking type", () => {
  expect(cookingRecipe("smelting", "minecraft:oak_log")).toEqual({
    result: "minecraft:charcoal",
    cookTime: 200,
  })
  expect(cookingRecipe("blasting", "minecraft:raw_iron")).toEqual({
    result: "minecraft:iron_ingot",
    cookTime: 100,
  })
  expect(cookingRecipe("smoking", "minecraft:potato")).toEqual({
    result: "minecraft:baked_potato",
    cookTime: 100,
  })
  expect(cookingRecipe("smoking", "minecraft:raw_iron")).toBeNull()
})

it("resolves tree block tags including nested tags", () => {
  expect(blockTags.dirt.has("minecraft:podzol")).toBe(true)
  expect(blockTags.replaceableByTrees.has("minecraft:oak_leaves")).toBe(true)
  expect(blockTags.flowers.has("minecraft:dandelion")).toBe(true)
  expect(blockTags.leaves.has("minecraft:cherry_leaves")).toBe(true)
  expect(blockTags.saplings.has("minecraft:mangrove_propagule")).toBe(true)
})

it("dumps occupied collision cells without merging interior grid planes", () => {
  expect(collision("stone")).toEqual([[0, 0, 0, 1, 1, 1]])
  expect(collision("air")).toEqual([])
  expect(collision("cobweb")).toEqual([])
  expect(collision("honey_block")).toEqual([[1 / 16, 0, 1 / 16, 15 / 16, 15 / 16, 15 / 16]])
  expect(collision("soul_sand")).toEqual(
    Array.from({ length: 7 }, (_, y) => [0, y / 8, 0, 1, (y + 1) / 8, 1]),
  )
  expect(
    collision("oak_trapdoor[facing=north,half=bottom,open=false,powered=false,waterlogged=false]"),
  ).toEqual([[0, 0, 0, 1, 3 / 16, 1]])
  expect(
    collision("oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=false]"),
  ).toEqual([
    [0, 0, 0, 1, 1 / 2, 1 / 2],
    [0, 0, 1 / 2, 1, 1 / 2, 1],
    [0, 1 / 2, 0, 1, 1, 1 / 2],
  ])
  const hopperCenter = collision("hopper[enabled=true,facing=down]").filter(
    ([minX, , minZ, maxX, , maxZ]) =>
      minX < 13 / 32 && maxX > 13 / 32 && minZ < 13 / 32 && maxZ > 13 / 32,
  )
  expect(hopperCenter.some(([, minY, , , maxY]) => minY < 1 / 4 && maxY > 1 / 4)).toBe(false)
  expect(hopperCenter.some(([, , , , maxY]) => maxY === 1 / 4)).toBe(true)
  expect(hopperCenter.some(([, minY]) => minY === 1 / 4)).toBe(true)
})

it("preserves source, flowing, falling, and waterlogged fluid states", () => {
  expect(fluid("water[level=0]")).toEqual([8, false])
  expect(fluid("water[level=1]")).toEqual([7, false])
  expect(fluid("water[level=8]")).toEqual([8, true])
  expect(fluid("oak_slab[type=bottom,waterlogged=true]")).toEqual([8, false])
  expect(fluid("oak_slab[type=bottom,waterlogged=false]")).toBeNull()
  expect(fluid("lava[level=0]")).toBeNull()
})

it("dumps movement coefficients with vanilla float decimal values", () => {
  expect(materialBlocks["minecraft:ice"]?.slipperiness).toBe(0.98)
  expect(materialBlocks["minecraft:slime_block"]?.slipperiness).toBe(0.8)
  expect(materialBlocks["minecraft:soul_sand"]?.velocityMultiplier).toBe(0.4)
  expect(materialBlocks["minecraft:stone"]?.slipperiness).toBe(0.6)
  expect(materialBlocks["minecraft:stone"]?.velocityMultiplier).toBe(1)
})

it("dumps vanilla blocksMovement independently of collision shape", () => {
  expect(blocksMovement("stone")).toBe(true)
  expect(blocksMovement("bamboo[age=0,leaves=none,stage=0]")).toBe(true)
  expect(blocksMovement("bamboo_sapling")).toBe(false)
  expect(blocksMovement("cobweb")).toBe(false)
  expect(blocksMovement("water[level=0]")).toBe(false)
  expect(blocksMovement("air")).toBe(false)
})

it("resolves the vanilla fall damage resetting block tag", () => {
  const { fallDamageResetting } = blockTags
  expect(fallDamageResetting.has("minecraft:cobweb")).toBe(true)
  expect(fallDamageResetting.has("minecraft:ladder")).toBe(true)
  expect(fallDamageResetting.has("minecraft:vine")).toBe(true)
  expect(fallDamageResetting.has("minecraft:sweet_berry_bush")).toBe(true)
  expect(fallDamageResetting.has("minecraft:stone")).toBe(false)
})

it("dumps vanilla block blast resistance with float decimal values", () => {
  expect(materialBlocks["minecraft:stone"]?.blastResistance).toBe(6)
  expect(materialBlocks["minecraft:obsidian"]?.blastResistance).toBe(1200)
  expect(materialBlocks["minecraft:glass"]?.blastResistance).toBe(0.3)
  expect(materialBlocks["minecraft:hopper"]?.blastResistance).toBe(4.8)
  expect(materialBlocks["minecraft:tnt"]?.blastResistance).toBe(0)
  expect(materialBlocks["minecraft:moving_piston"]?.blastResistance).toBe(0)
  expect(materialBlocks["minecraft:water"]?.blastResistance).toBe(100)
})

it("dumps block loot tables, including shared tables and blocks without drops", () => {
  expect(materialBlocks["minecraft:stone"]?.lootTable).toBe("minecraft:blocks/stone")
  expect(materialBlocks["minecraft:redstone_wall_torch"]?.lootTable).toBe(
    "minecraft:blocks/redstone_torch",
  )
  expect(materialBlocks["minecraft:air"]?.lootTable).toBeNull()
  const pools = lootTables["minecraft:blocks/oak_leaves"]?.pools
  expect(pools).toHaveLength(3)
  expect(pools?.[0]?.entries[0]?.type).toBe("minecraft:alternatives")
  for (const [id, { lootTable }] of Object.entries(materialBlocks)) {
    if (lootTable !== null) expect(Object.hasOwn(lootTables, lootTable), id).toBe(true)
  }
})

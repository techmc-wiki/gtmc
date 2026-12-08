import { expect, it } from "vite-plus/test"

import { blockTags, compostChance, cookingRecipe, fuelTime } from "../src/rules/materials"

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

import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { blueprintOf, BOUNDS } from "./helpers"

const FURNACE: Pos = [5, 65, 5]
const READ: Pos = [5, 65, 4]

it.each([
  ["furnace", 200, 1600],
  ["blast_furnace", 100, 800],
  ["smoker", 100, 800],
] as const)("cooks one item with one coal in a %s", (block, ticks, fuelTime) => {
  // Cooking recipe JSON (`iron_ingot_from_{smelting,blasting}_raw_iron` and
  // `cooked_beef_from_smoking`):2–10. AbstractFurnaceBlockEntity.java:117–123,244–305.
  const input = block === "smoker" ? "minecraft:beef" : "minecraft:raw_iron"
  const result = block === "smoker" ? "minecraft:cooked_beef" : "minecraft:iron_ingot"
  const state = `minecraft:${block}[facing=north,lit=false]`
  const ruleset = createRuleset()
  const world = coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds: BOUNDS, placementOffset: [0, 0, 0] },
    decodeLitematic(
      blueprintOf(
        [
          [FURNACE, state],
          [READ, "minecraft:comparator[facing=south,mode=compare,powered=true]"],
          [[5, 64, 4], "minecraft:stone"],
        ],
        [
          [
            FURNACE,
            {
              CookTimeTotal: ticks,
              Items: [
                { Slot: 0, Count: 1, id: input },
                { Slot: 1, Count: 1, id: "minecraft:coal" },
              ],
            },
          ],
          [READ, { OutputSignal: 1 }],
        ],
      ),
    ),
  )

  const ignition = world.step()
  const lit = state.replace("false", "true")
  expect(
    ignition.events.flatMap((e) => {
      if (e.kind === "world.inventory") return [`slot:${e.slot}`]
      if (e.kind === "world.write") return [`${e.flags}:${e.after.state}`]
      if (e.kind === "nc.call" && e.callSite === "update_comparators") return ["dirty"]
      return []
    }),
  ).toEqual(["slot:1", `3:${lit}`, "dirty", "dirty"])
  expect(world.getFurnaceTimer(FURNACE)).toEqual({
    burnTime: fuelTime,
    fuelTime,
    cookTime: 1,
    cookTimeTotal: ticks,
  })

  for (let i = 2; i < ticks; i++) world.step()
  expect(world.getInventory(FURNACE)?.[2]).toBeNull()
  expect(world.getFurnaceTimer(FURNACE)).toEqual({
    burnTime: fuelTime - ticks + 2,
    fuelTime,
    cookTime: ticks - 1,
    cookTimeTotal: ticks,
  })
  const craft = world.step()
  expect(
    craft.events.flatMap((e) => {
      if (e.kind === "world.inventory") return [`slot:${e.slot}`]
      if (e.kind === "nc.call" && e.callSite === "update_comparators") return ["dirty"]
      return []
    }),
  ).toEqual(["slot:2", "slot:0", "dirty"])
  expect(world.getInventory(FURNACE)).toEqual([null, null, { id: result, count: 1, tag: null }])
  expect(world.getFurnaceTimer(FURNACE)).toEqual({
    burnTime: fuelTime - ticks + 1,
    fuelTime,
    cookTime: 0,
    cookTimeTotal: ticks,
  })
})

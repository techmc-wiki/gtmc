import { expect, it } from "vite-plus/test"

import { Ruleset, StateTable } from "../src/rules"
import { blockLoot } from "../src/rules/loot"
import type { Pos } from "../src/wire"
import { World } from "../src/world/world"
import { BOUNDS, expectCode } from "./helpers"

const at: Pos = [5, 65, 5]
const above: Pos = [5, 66, 5]
const item = (id: string, count = 1) => ({ id: `minecraft:${id}`, count, tag: null })

function lootWorld(...outcomes: number[]) {
  const ruleset = new Ruleset(
    [
      "stone",
      "glass",
      "oak_slab",
      "redstone_wire",
      "redstone_ore",
      "oak_leaves",
      "wheat",
      "snow",
      "tall_grass",
      "shulker_box",
      "moving_piston",
    ].map((id) => ({ id: `minecraft:${id}` })),
  )
  const states = new StateTable(ruleset)
  const picks: (readonly number[])[] = []
  const w = new World(
    { ruleset, states, bounds: BOUNDS, placementOffset: [0, 0, 0] },
    {
      pick(site, pos, weights) {
        expect([site, pos]).toEqual(["loot", at])
        const outcome = outcomes[picks.length]
        if (outcome === undefined) throw new Error("unexpected loot draw")
        picks.push(weights)
        return outcome
      },
      sample() {
        throw new Error("unexpected loot stream")
      },
    },
  )
  return {
    w,
    picks,
    loot: (state: string, entity = false) =>
      blockLoot(w, at, states.parse(`minecraft:${state}`), entity),
  }
}

it("uses the empty tool and resolves item counts from block state", () => {
  const { loot } = lootWorld()
  expect(loot("stone")).toEqual([item("cobblestone")])
  expect(loot("glass")).toEqual([])
  expect(loot("oak_slab[type=double,waterlogged=false]")).toEqual([item("oak_slab", 2)])
  expect(loot("redstone_wire[east=none,north=none,power=0,south=none,west=none]")).toEqual([
    item("redstone"),
  ])
})

it("draws 4 or 5 redstone dust from the ore without a fortune draw", () => {
  const { loot, picks } = lootWorld(0, 1)
  expect(loot("redstone_ore[lit=false]")).toEqual([item("redstone", 4)])
  expect(loot("redstone_ore[lit=false]")).toEqual([item("redstone", 5)])
  expect(picks).toEqual([
    [0.5, 0.5],
    [0.5, 0.5],
  ])
})

it("draws sapling, stick, stick count and apple in pool order", () => {
  const { loot, picks } = lootWorld(1, 1, 1, 1)
  expect(loot("oak_leaves[distance=7,persistent=false,waterlogged=false]")).toEqual([
    item("oak_sapling"),
    item("stick", 2),
    item("apple"),
  ])
  const [sapling, stick, apple] = [0.05, 0.02, 0.005].map((p) => {
    const q = Math.ceil(p * 2 ** 24) / 2 ** 24
    return [1 - q, q]
  })
  expect(picks).toEqual([sapling, stick, [0.5, 0.5], apple])
})

it("applies wheat's three binomial trials to the base seed count", () => {
  const { loot, picks } = lootWorld(2)
  expect(loot("wheat[age=7]")).toEqual([item("wheat"), item("wheat_seeds", 3)])
  const p = Math.ceil(Math.fround(0.5714286) * 2 ** 24) / 2 ** 24
  const q = 1 - p
  expect(picks).toEqual([[q ** 3, 3 * p * q ** 2, 3 * p ** 2 * q, p ** 3]])
})

it("requires an entity for snow drops and the live upper half for tall grass", () => {
  const { loot, picks, w } = lootWorld(1)
  expect(loot("snow[layers=3]")).toEqual([])
  expect(loot("snow[layers=3]", true)).toEqual([item("snowball", 3)])
  expect(loot("tall_grass[half=lower]")).toEqual([])
  w.place(above, w.states.parse("minecraft:tall_grass[half=lower]"))
  expect(loot("tall_grass[half=lower]")).toEqual([])
  w.place(above, w.states.parse("minecraft:tall_grass[half=upper]"))
  expect(loot("tall_grass[half=lower]")).toEqual([item("wheat_seeds")])
  expect(picks).toEqual([[0.875, 0.125]])
})

it("drops the moving piston's carried state, not the placeholder", () => {
  const { w, loot } = lootWorld()
  const state = "moving_piston[facing=east,type=normal]"
  w.place(at, w.states.parse(`minecraft:${state}`))
  expect(loot(state)).toEqual([])
  w.addPiston(at, {
    pushed: w.states.parse("minecraft:oak_slab[type=double,waterlogged=false]"),
    facing: "east",
    extending: true,
    source: false,
  })
  expect(loot(state)).toEqual([item("oak_slab", 2)])
})

it("writes the empty shulker's canonical item tag and rejects contents", () => {
  const { w, loot } = lootWorld()
  const state = "shulker_box[facing=up]"
  w.placeInventory(at, ["inventory", Array.from({ length: 27 }, () => null)])
  expect(loot(state)).toEqual([
    {
      ...item("shulker_box"),
      tag: '{"BlockEntityTag":{"Items":[],"id":"minecraft:shulker_box"}}',
    },
  ])
  w.writeInventorySlot(at, 26, item("stone"))
  expectCode(() => loot(state), "E_UNSUPPORTED_MECHANISM")
})

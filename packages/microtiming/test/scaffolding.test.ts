import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { coldWorld } from "../src/import/cold"
import type { Blueprint } from "../src/import/litematic"
import type { NbtCompound, NbtValue } from "../src/import/nbt"
import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { NOTIFY_ALL, World } from "../src/world/world"
import { expectCode } from "./helpers"

const box = [-3, -2, -3, 6, 8, 6] as const
const stone = "minecraft:stone"
const scaffold = (distance: number, bottom = false, waterlogged = false) =>
  `minecraft:scaffolding[bottom=${bottom},distance=${distance},waterlogged=${waterlogged}]`
const water = "minecraft:water[level=0]"
const anchor: Pos = [0, 0, 0]
const landing: Pos = [0, 1, 0]
const upper: Pos = [0, 3, 0]
const stick = { id: "minecraft:stick", count: 1, tag: null }
const scaffoldItem = { id: "minecraft:scaffolding", count: 1, tag: null }

function context(explosionNoBlockDamage = false) {
  const ruleset = createRuleset()
  return {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-3, -2, -3], max: [5, 7, 5] },
    placementOffset: [0, 0, 0],
    gamerules: { doTileDrops: true, randomTickSpeed: 3 },
    carpet: {
      hopperCounters: false,
      hopperCountersUnlimitedSpeed: false,
      hopperNoItemCost: false,
      dispenserNoItemCost: false,
      dropperNoItemCost: false,
      explosionNoBlockDamage,
      redstoneTorchNoBurnout: false,
      leavesNoDecay: false,
    },
  } satisfies ConstructorParameters<typeof World>[0]
}

function world(explosionNoBlockDamage = false) {
  return new World(context(explosionNoBlockDamage), {
    pick: () => 0,
    sample: () => Object.assign(new CheckedRandom(123n), { sample: 0, samples: 1 }),
  })
}

function moving(pos: Vec3, vel: Vec3 = [0, 0, 0]) {
  return {
    pos,
    vel,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  }
}

function step(w: World, ticks: number) {
  for (let i = 0; i < ticks; i++) w.step()
}

it("recomputes a tower and its overhang one neighbor tick at a time after support is removed", () => {
  const w = world()
  const top: Pos = [0, 2, 0]
  const overhang: Pos = [1, 2, 0]
  const rooted = w.states.parse(scaffold(0))
  const hanging = w.states.parse(scaffold(1, true))
  w.place(anchor, w.states.parse(stone))
  w.place(landing, rooted)
  w.place(top, rooted)
  w.place(overhang, hanging)
  w.entry(null)
  w.setBlockState(anchor, AIR, NOTIFY_ALL)

  w.step()
  expect([w.getState(landing), w.getState(top), w.getState(overhang)]).toEqual([
    AIR,
    rooted,
    hanging,
  ])
  w.step()
  expect([w.getState(top), w.getState(overhang)]).toEqual([
    w.states.parse(scaffold(2, true)),
    hanging,
  ])
  w.step()
  expect([w.getState(top), w.getState(overhang)]).toEqual([
    w.states.parse(scaffold(2, true)),
    w.states.parse(scaffold(3, true)),
  ])
  step(w, 5)
  expect([w.getState(top), w.getState(overhang)]).toEqual([AIR, AIR])
  expect(w.entitiesInBox(box, ["item", "falling_block"])).toMatchObject([
    { kind: "item", stack: scaffoldItem },
    { kind: "item", stack: scaffoldItem },
    { kind: "item", stack: scaffoldItem },
  ])
})

it.each([
  stone,
  "minecraft:oak_fence[east=false,north=false,south=false,waterlogged=false,west=false]",
])("lands falling scaffolding on %s and places it only with valid support", (support) => {
  const w = world()
  w.place(anchor, w.states.parse(support))
  w.entry(null)
  w.setBlockState(upper, w.states.parse(scaffold(7)), NOTIFY_ALL)
  w.step()
  expect(w.getState(upper)).toBe(AIR)
  expect(w.entitiesInBox(box, ["falling_block"])).toMatchObject([{ kind: "falling_block" }])

  step(w, 14)
  expect(w.entitiesInBox(box, ["falling_block"])).toEqual([])
  expect(w.states.get(w.getState(landing)).name).toBe(
    support === stone ? scaffold(0) : "minecraft:air",
  )
  expect(w.entitiesInBox(box, ["item"])).toMatchObject(
    support === stone ? [] : [{ kind: "item", stack: scaffoldItem }],
  )
})

it("leaves water at the original cell and restores waterlogging when it lands in water", () => {
  const w = world()
  const flooded = w.states.parse(scaffold(7, false, true))
  w.place(anchor, w.states.parse(stone))
  w.place(landing, w.states.parse(water))
  w.place(upper, flooded)
  w.entry(null)
  w.setBlockState([1, 3, 0], w.states.parse(stone), NOTIFY_ALL)
  w.step()
  expect(w.states.get(w.getState(upper)).name).toBe(water)
  expect(w.entitiesInBox(box, ["falling_block"])).toMatchObject([
    { block: w.states.parse(scaffold(7, true)) },
  ])
  step(w, 14)
  expect(w.states.get(w.getState(landing)).name).toBe(scaffold(0, false, true))
})

it("supports an item above the top but lets an item below the top fall through", () => {
  const w = world()
  w.place(anchor, w.states.parse(stone))
  w.place(landing, w.states.parse(scaffold(0)))
  for (const y of [2, 1.5]) {
    w.placeEntity({
      ...moving([0.5, y, 0.5]),
      kind: "item",
      stack: stick,
      health: 5,
      pickupDelay: 32767,
      ageMod40: 0,
      infiniteAge: false,
    })
  }
  w.entry(null)
  w.step()
  expect(w.entitiesInBox(box, ["item"])).toMatchObject([
    { pos: [0.5, 2, 0.5], onGround: true },
    { pos: [0.5, 1.46, 0.5], onGround: false },
  ])
})

function blastVelocity(withScaffolding: boolean) {
  const w = world(true)
  if (withScaffolding) w.place(upper, w.states.parse(scaffold(0)))
  w.placeEntity({ ...moving([0.5, 3.86, 0.5], [0, 0.04, 0]), kind: "tnt", fuse: 1 })
  w.placeEntity({
    ...moving([2.5, 3.9, 0.5]),
    kind: "falling_block",
    block: w.states.parse(scaffold(7)),
    time: 0,
    dropItem: true,
  })
  w.entry(null)
  w.step()
  const entity = w.entitiesInBox(box, ["falling_block"])[0]
  if (entity?.kind !== "falling_block") throw new Error("expected falling scaffolding")
  return entity.vel
}

it("passes blast exposure rays through scaffolding and knocks back a falling block", () => {
  const unshielded = blastVelocity(false)
  expect(unshielded[0]).toBeGreaterThan(0)
  expect(blastVelocity(true)).toEqual(unshielded)
})

function blueprint(blockName: string, dropItem?: number): Blueprint {
  const nbt: NbtCompound = new Map<string, NbtValue>([
    ["id", "minecraft:falling_block"],
    ["Pos", [0.5, 3, 0.5].map((value) => ({ type: 6, value }))],
    [
      "BlockState",
      new Map<string, NbtValue>([
        ["Name", blockName],
        ["Properties", new Map([["bottom", "true"]])],
      ]),
    ],
    ["Time", { type: 3, value: 599 }],
  ])
  if (dropItem !== undefined) nbt.set("DropItem", { type: 1, value: dropItem })
  return {
    regions: [
      {
        name: "fixture",
        min: anchor,
        position: anchor,
        size: [1, 4, 1],
        palette: [{ name: "minecraft:air", properties: {} }],
        paletteIndex: () => 0,
        tileEntities: [],
        entities: [{ nbt, nbtPath: ".Regions.fixture.Entities[0]" }],
        pendingTicks: 0,
      },
    ],
  }
}

it("imports falling scaffolding with its NBT fields but rejects falling sand", () => {
  const ctx = context()
  const w = coldWorld(ctx, blueprint("minecraft:scaffolding"))
  expect(w.entitiesInBox(box, ["falling_block"])).toMatchObject([
    { pos: [0.5, 3, 0.5], block: ctx.states.parse(scaffold(7, true)), time: 599, dropItem: true },
  ])
  expectCode(() => coldWorld(ctx, blueprint("minecraft:sand")), "E_UNSUPPORTED_MECHANISM")
})

it("discards a falling block after 600 ticks without dropping when DropItem is false", () => {
  const w = coldWorld(context(), blueprint("minecraft:scaffolding", 0))
  w.entry(null)
  w.step()
  expect(w.entitiesInBox(box, ["falling_block"])).toMatchObject([{ kind: "falling_block" }])
  w.step()
  expect(w.entitiesInBox(box, ["falling_block", "item"])).toEqual([])
})

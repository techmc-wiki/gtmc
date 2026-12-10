import { expect, it } from "vite-plus/test"

import { checkpointIdentity } from "../src/graph/identity"
import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { AIR, Ruleset, StateTable } from "../src/rules/registry"
import { canonicalJson, type Pos } from "../src/wire"
import { FORCE_STATE, type SimContext, World } from "../src/world/world"
import { blueprintOf, expectCode } from "./helpers"
import type { FixtureTileData } from "./litematic"

const HOPPER = "minecraft:hopper[enabled=true,facing=down]"
const FURNACE = "minecraft:furnace[facing=north,lit=true]"
const SMOKER = "minecraft:smoker[facing=north,lit=false]"
const CHEST = "minecraft:chest[facing=north,type=single,waterlogged=false]"
const ORIGIN: Pos = [0, 0, 0]

const identity = (world: World) => canonicalJson(checkpointIdentity(world.record()))

function fixture(cells: [Pos, string][], tiles: [Pos, FixtureTileData][], offset = 0) {
  const ruleset = new Ruleset([
    {
      id: "minecraft:hopper",
      blockEntity: { inventorySize: 5, ticker: "hopper" },
      behavior: {
        tick(w, pos) {
          const { cooldown } = w.getHopperTimer(pos)
          w.setHopperTimer(pos, { cooldown: Math.max(0, cooldown - 1), lastTickTime: w.getTime() })
        },
        scheduledTick(w, pos) {
          w.setBlockState(pos, AIR, FORCE_STATE)
        },
      },
    },
    {
      id: "minecraft:furnace",
      blockEntity: { inventorySize: 3, ticker: "furnace" },
      behavior: {
        tick(w, pos) {
          const timer = w.getFurnaceTimer(pos)
          if (timer.burnTime > 0) w.setFurnaceTimer(pos, { ...timer, burnTime: timer.burnTime - 1 })
        },
      },
    },
    { id: "minecraft:smoker", behavior: {}, blockEntity: { inventorySize: 3, ticker: "furnace" } },
    { id: "minecraft:chest", behavior: {}, blockEntity: { inventorySize: 27 } },
  ])
  const ctx: SimContext = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [offset, 0, 0], max: [offset + 32, 0, 0] },
    placementOffset: [offset, 0, 0],
  }
  return coldWorld(ctx, decodeLitematic(blueprintOf(cells, tiles)))
}

it("ticks imported block entities in translated Java hash order and preserves checkpoint order", () => {
  const hopper = ORIGIN
  const otherHopper: Pos = [32, 0, 0]
  const furnace: Pos = [16, 0, 0]
  const smoker: Pos = [8, 0, 0]
  const chests: Pos[] = [1, 2, 3, 4, 5, 6, 7, 9, 10].map((x) => [x, 0, 0])
  const Items = [{ Slot: 1, id: "minecraft:white_carpet", Count: 1 }]
  const world = fixture(
    [
      [hopper, HOPPER],
      [otherHopper, HOPPER],
      [furnace, FURNACE],
      [smoker, SMOKER],
      ...chests.map((p): [Pos, string] => [p, CHEST]),
    ],
    [
      [otherHopper, {}],
      [smoker, { Items }],
      [hopper, { TransferCooldown: 3 }],
      [furnace, { BurnTime: 9, CookTime: 4, CookTimeTotal: 200, Items }],
      ...chests.map((p): [Pos, FixtureTileData] => [p, {}]),
    ],
    16,
  )
  // Thirteen tile entities resize the table to 32 bins. At y=z=0, the positive x is the hash:
  // 32 occupies bin 0; 48 precedes 16 in bin 16 by insertion order; 24 occupies bin 24.
  const order = [
    [32, 0, 0],
    [48, 0, 0],
    [16, 0, 0],
    [24, 0, 0],
  ]
  expect(world.getHopperTimer([48, 0, 0])).toEqual({ cooldown: -1, lastTickTime: null })
  expect(world.getHopperTimer([16, 0, 0])).toEqual({ cooldown: 3, lastTickTime: null })
  expect(world.getFurnaceTimer([32, 0, 0])).toEqual({
    burnTime: 9,
    cookTime: 4,
    cookTimeTotal: 200,
    fuelTime: 67,
  })
  expect(world.getFurnaceTimer([24, 0, 0])).toEqual({
    burnTime: 0,
    cookTime: 0,
    cookTimeTotal: 0,
    fuelTime: 33,
  })
  const restored = World.restore(world.ctx, world.record())
  for (const current of [world, restored]) {
    const begins = current.step().events.filter((e) => e.kind === "ticker.execute.begin")
    expect(begins.map((e) => [e.targetPos, e.motion])).toEqual(order.map((p) => [p, null]))
    expect(current.getHopperTimer([16, 0, 0]).cooldown).toBe(2)
    expect(current.getFurnaceTimer([32, 0, 0]).burnTime).toBe(8)
  }
})

it("settles only after an unchanged tick and ignores a running hopper clock", () => {
  const furnace: Pos = [1, 0, 0]
  const world = fixture(
    [
      [ORIGIN, HOPPER],
      [furnace, FURNACE],
    ],
    [
      [ORIGIN, { TransferCooldown: 1 }],
      [furnace, { BurnTime: 2 }],
    ],
  )
  expect(world.isQuiet()).toBe(false)
  world.step()
  expect(world.isQuiet()).toBe(false)
  world.step()
  expect(world.isQuiet()).toBe(false)
  const settledIdentity = identity(world)
  world.step()
  expect(world.isQuiet()).toBe(true)
  expect(identity(world)).toBe(settledIdentity)

  const record = world.record()
  const variant = World.restore(world.ctx, record)
  variant.setHopperTimer(ORIGIN, { ...variant.getHopperTimer(ORIGIN), cooldown: 9 })
  expect(identity(variant)).not.toBe(settledIdentity)
  variant.setHopperTimer(ORIGIN, { cooldown: 0, lastTickTime: 0 })
  expect(identity(variant)).toBe(settledIdentity)
  variant.setFurnaceTimer(furnace, { ...variant.getFurnaceTimer(furnace), cookTime: 50 })
  expect(identity(variant)).not.toBe(settledIdentity)
  variant.setFurnaceTimer(furnace, world.getFurnaceTimer(furnace))
  expect(identity(variant)).toBe(settledIdentity)
  variant.writeInventorySlot(furnace, 1, { id: "minecraft:coal", count: 2, tag: null })
  expect(identity(variant)).not.toBe(settledIdentity)
  expect(identity(World.restore(world.ctx, record))).toBe(settledIdentity)
})

it("unbinds a removed ticker before its turn and drops its inventory and timer", () => {
  const world = fixture([[ORIGIN, HOPPER]], [[ORIGIN, {}]])
  world.scheduleBlockTick(ORIGIN, world.states.typeOf(world.getState(ORIGIN)), 1)
  world.entry(null)
  expect(world.step().events.map((e) => e.kind)).toEqual([
    "tileTick.dequeue",
    "tileTick.execute.begin",
    "world.write",
    "tileTick.execute.end",
  ])
  expectCode(() => world.getHopperTimer(ORIGIN), "E_ENGINE_FAULT")
  expect(world.getInventory(ORIGIN)).toBeUndefined()
  expect(world.isQuiet()).toBe(true)
  expect(world.step().events).toEqual([])
})

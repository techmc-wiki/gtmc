import { expect, it } from "vite-plus/test"

import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { NOTIFY_ALL, NOTIFY_LISTENERS, World } from "../src/world/world"

const A: Pos = [0, 0, 0]
const E: Pos = [1, 0, 0]
const X: Pos = [2, 0, 0]
const SOURCE = "water[level=0]"
const bottom = "oak_slab[type=bottom,waterlogged=false]"

function world(doTileDrops = false) {
  const ruleset = createRuleset()
  return new World(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [-7, -2, -7], max: [7, 4, 7] },
      placementOffset: A,
      gamerules: { doTileDrops, randomTickSpeed: 3 },
    },
    {
      pick() {
        throw new Error("unexpected loot pick")
      },
      sample: () => Object.assign(new CheckedRandom(42n), { sample: 0, samples: 1 }),
    },
  )
}

function state(w: World, name: string) {
  return w.states.parse(`minecraft:${name}`)
}

function advance(w: World, ticks: number) {
  for (let i = 1; i < ticks; i++) w.step()
  return w.step().events
}

function corridor(target: string, secondSource = false, doTileDrops = false) {
  const w = world(doTileDrops)
  for (let x = 0; x <= 2; x++) {
    w.place([x, -1, 0], state(w, "stone"))
    w.place([x, 0, -1], state(w, "stone"))
    w.place([x, 0, 1], state(w, "stone"))
  }
  w.place([-1, 0, 0], state(w, "stone"))
  w.place([3, 0, 0], state(w, "stone"))
  w.place(E, state(w, target))
  w.place(X, state(w, secondSource ? SOURCE : "stone"))
  return w
}

it.each([3, 5])("follows all nearest holes %i blocks away in vanilla write order", (distance) => {
  const w = world()
  for (let x = -6; x <= 6; x++) {
    for (let z = -6; z <= 6; z++) {
      if ((x === distance && z === 0) || (x === 0 && Math.abs(z) === distance)) continue
      w.place([x, -1, z], state(w, "stone"))
    }
  }
  w.place(A, state(w, SOURCE))
  w.setBlockState([0, -1, 0], state(w, "granite"), NOTIFY_ALL)
  expect(w.entry(null).events).toContainEqual(
    expect.objectContaining({
      kind: "fluidTick.enqueue",
      item: expect.objectContaining({ pos: A, fluid: "minecraft:water", triggerTick: 5 }),
    }),
  )
  const north: Pos = [0, 0, -1]
  expect(advance(w, 4).some((e) => e.kind === "world.write")).toBe(false)
  expect(w.getState(north)).toBe(AIR)
  expect(w.step().events.filter((e) => e.kind === "world.write")).toMatchObject(
    [north, [0, 0, 1], E].map((pos) => ({
      targetPos: pos,
      after: { state: "minecraft:water[level=1]" },
      flags: 3,
    })),
  )
  advance(w, 5)
  expect(w.getState([0, 0, -2])).toBe(state(w, "water[level=2]"))
  expect(w.getState([-1, 0, 0])).toBe(AIR)
})

it("falls, spreads at the landing cell, and drains in scheduled order", () => {
  const w = corridor("air")
  const mid: Pos = [0, 1, 0]
  const top: Pos = [0, 2, 0]
  const stone = state(w, "stone")
  for (const y of [1, 2]) {
    for (const [x, z] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ] as const) {
      w.place([x, y, z], stone)
    }
  }
  w.place([1, -1, 0], stone)
  w.setBlockState(top, state(w, SOURCE), NOTIFY_ALL)
  advance(w, 5)
  expect(w.fluidAt(mid)).toEqual([8, true])
  expect(w.getState(mid)).toBe(state(w, "water[level=8]"))
  expect(w.getState(A)).toBe(AIR)
  advance(w, 5)
  expect(w.getState(A)).toBe(state(w, "water[level=8]"))
  expect(w.getState(E)).toBe(AIR)
  advance(w, 5)
  expect(w.getState(E)).toBe(state(w, "water[level=1]"))

  w.setBlockState(top, AIR, NOTIFY_ALL)
  const drain = []
  for (let tick = 16; tick <= 60; tick++) {
    for (const e of w.step().events) {
      if (e.kind === "world.write" && e.phase === "fluidTicks.run") {
        drain.push([e.tick, e.targetPos, e.after.state, e.flags])
      }
    }
  }
  expect(drain).toEqual([
    [20, mid, null, 3],
    [25, A, "minecraft:water[level=2]", 2],
    [30, E, "minecraft:water[level=3]", 2],
    [35, A, "minecraft:water[level=4]", 2],
    [40, E, "minecraft:water[level=5]", 2],
    [45, A, "minecraft:water[level=6]", 2],
    [50, E, "minecraft:water[level=7]", 2],
    [55, A, null, 3],
    [60, E, null, 3],
  ])
})

it("converts flowing water over a solid floor between two sources", () => {
  const w = corridor("water[level=1]", true)
  w.place(A, state(w, SOURCE))
  w.replaceWithStateForNeighborUpdate("west", w.getState(A), E, A, NOTIFY_LISTENERS, 512)
  const events = advance(w, 5)
  expect(w.getState(E)).toBe(state(w, SOURCE))
  expect(events.filter((e) => e.kind === "world.write")).toMatchObject([
    { targetPos: E, flags: NOTIFY_LISTENERS, after: { state: "minecraft:water[level=0]" } },
  ])
})

it("does not let water out of the bottom slab's full downward face", () => {
  const w = world()
  w.place(A, state(w, "oak_slab[type=bottom,waterlogged=true]"))
  const sides: readonly Pos[] = [[0, 0, -1], E, [0, 0, 1], [-1, 0, 0]]
  for (const pos of sides) w.place(pos, state(w, "stone"))
  const below: Pos = [0, -1, 0]
  w.replaceWithStateForNeighborUpdate("down", AIR, A, below, NOTIFY_LISTENERS, 512)
  expect(advance(w, 5)).toContainEqual(
    expect.objectContaining({ kind: "fluidTick.execute.begin", targetPos: A }),
  )
  expect(w.getState(below)).toBe(AIR)
})

it.each(["top", "bottom"])(
  "checks the combined side faces of a %s slab and a bottom slab",
  (type) => {
    const w = corridor(bottom, true)
    w.place(A, state(w, `oak_slab[type=${type},waterlogged=true]`))
    w.replaceWithStateForNeighborUpdate("up", AIR, A, [0, 1, 0], NOTIFY_LISTENERS, 512)
    expect(advance(w, 5)).toContainEqual(
      expect.objectContaining({ kind: "fluidTick.execute.begin", targetPos: A }),
    )
    expect(w.getState(E)).toBe(state(w, `oak_slab[type=bottom,waterlogged=${type === "bottom"}]`))
  },
)

it.each([
  [bottom, "oak_slab[type=bottom,waterlogged=true]"],
  [
    "oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=false]",
    "oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=true]",
  ],
  ["candle[candles=1,lit=true,waterlogged=false]", "candle[candles=1,lit=false,waterlogged=true]"],
  ["oak_slab[type=double,waterlogged=false]", "oak_slab[type=double,waterlogged=false]"],
])("fills %s only with an eligible still-water conversion", (dry, converted) => {
  for (const secondSource of [false, true]) {
    const w = corridor(dry, secondSource)
    w.setBlockState(A, state(w, SOURCE), NOTIFY_ALL)
    const events = advance(w, 5)
    expect(w.getState(E)).toBe(state(w, secondSource ? converted : dry))
    if (secondSource && dry.startsWith("candle")) {
      expect(events.filter((e) => e.kind === "world.write")).toMatchObject([
        { targetPos: E, flags: 11, after: { state: `minecraft:${converted}` } },
      ])
    }
  }
})

it.each([false, true])("breaks a torch before replacing it (doTileDrops=%s)", (doTileDrops) => {
  const w = corridor("redstone_torch[lit=true]", false, doTileDrops)
  w.setBlockState(A, state(w, SOURCE), NOTIFY_ALL)
  const events = advance(w, 5).filter((e) => e.kind === "entity.spawn" || e.kind === "world.write")
  const write = { kind: "world.write", targetPos: E, after: { state: "minecraft:water[level=1]" } }
  expect(events).toMatchObject(
    doTileDrops
      ? [
          {
            kind: "entity.spawn",
            entityKind: "item",
            item: { id: "minecraft:redstone_torch", count: 1 },
          },
          write,
        ]
      : [write],
  )
})

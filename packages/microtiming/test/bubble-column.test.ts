import { expect, it } from "vite-plus/test"

import { move } from "../src/entity/move"
import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { NOTIFY_LISTENERS, World } from "../src/world/world"

const SOUL_SAND = "minecraft:soul_sand"
const MAGMA_BLOCK = "minecraft:magma_block"
const STONE = "minecraft:stone"
const WATER = "minecraft:water[level=0]"
const FALLING_WATER = "minecraft:water[level=8]"
const UPWARD = "minecraft:bubble_column[drag=false]"
const DOWNWARD = "minecraft:bubble_column[drag=true]"

const at = (y: number): Pos => [0, y, 0]

function world(column: readonly string[] = []): World {
  const ruleset = createRuleset()
  const w = new World({
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-2, -2, -2], max: [2, 6, 2] },
    placementOffset: [0, 0, 0],
  })
  const stone = w.states.parse(STONE)
  w.place(at(-1), stone)
  const sides = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const
  for (let y = 0; y < column.length; y++) {
    for (const [x, z] of sides) w.place([x, y, z], stone)
  }
  for (const [y, name] of column.entries()) w.place(at(y), w.states.parse(name))
  return w
}

function advance(w: World, ticks: number): void {
  for (let tick = 0; tick < ticks; tick++) w.step()
}

it("fills the still-water stack 20 ticks after a water PP from above", () => {
  const w = world([SOUL_SAND, WATER, WATER, STONE, WATER])
  w.updateShapes(at(1), w.getState(at(1)), NOTIFY_LISTENERS, 512)
  w.entry(null)

  advance(w, 19)
  expect(w.states.get(w.getState(at(1))).name).toBe(WATER)
  expect(w.step().core.writes).toEqual([
    { pos: at(1), state: UPWARD },
    { pos: at(2), state: UPWARD },
  ])
})

it("creates a downward column when magma is added, stopping at falling water", () => {
  const w = world([STONE, WATER, FALLING_WATER, WATER])
  w.setBlockState(at(0), w.states.parse(MAGMA_BLOCK), NOTIFY_LISTENERS)
  w.entry(null)

  advance(w, 19)
  expect(w.states.get(w.getState(at(1))).name).toBe(WATER)
  expect(w.step().core.writes).toEqual([{ pos: at(1), state: DOWNWARD }])
})

it("restores water from the bottom up 5 ticks after the source is replaced", () => {
  const w = world([SOUL_SAND, UPWARD, UPWARD, UPWARD])
  w.setBlockState(at(0), w.states.parse(STONE), NOTIFY_LISTENERS)
  w.entry(null)

  advance(w, 4)
  expect(w.states.get(w.getState(at(1))).name).toBe(UPWARD)
  expect(w.step().core.writes).toEqual([
    { pos: at(1), state: WATER },
    { pos: at(2), state: WATER },
    { pos: at(3), state: WATER },
  ])
})

it("extends a column from an unchanged base but stops at the next unchanged cell", () => {
  const w = world([SOUL_SAND, UPWARD, WATER, UPWARD, WATER])
  w.replaceWithStateForNeighborUpdate("up", w.getState(at(2)), at(1), at(2), NOTIFY_LISTENERS, 512)
  w.entry(null)

  advance(w, 4)
  expect(w.states.get(w.getState(at(2))).name).toBe(WATER)
  expect(w.step().core.writes).toEqual([{ pos: at(2), state: UPWARD }])
})

it("leaves air above soul sand unchanged when the scheduled tick runs", () => {
  const w = world()
  w.setBlockState(at(0), w.states.parse(SOUL_SAND), NOTIFY_LISTENERS)
  w.entry(null)

  advance(w, 19)
  const frame = w.step()
  expect(frame.events).toContainEqual(
    expect.objectContaining({ kind: "tileTick.execute.begin", state: SOUL_SAND }),
  )
  expect(frame.core.writes).toEqual([])
  expect(w.getState(at(1))).toBe(AIR)
})

it.each([
  { column: UPWARD, surface: false, kick: 0.06, limit: 0.7 },
  { column: UPWARD, surface: true, kick: 0.1, limit: 1.8 },
  { column: DOWNWARD, surface: false, kick: -0.03, limit: -0.3 },
  { column: DOWNWARD, surface: true, kick: -0.03, limit: -0.9 },
])("applies $kick per item contact with a limit of $limit (surface: $surface)", (test) => {
  const w = world([test.column, ...(test.surface ? [] : [WATER])])
  const item = w.spawnEntity({
    kind: "item",
    pos: [0.5, 0.5, 0.5],
    vel: [0.125, 0, -0.25],
    onGround: false,
    fallDistance: 3,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    fireTicks: -1,
    touchingWater: false,
    pickupDelay: 0,
    health: 5,
    ageMod40: 0,
    infiniteAge: false,
    stack: { id: "minecraft:stick", count: 1, tag: null },
  })
  if (item.kind !== "item") throw new Error("Expected an item")

  move(w, item, [0, 0, 0])
  expect(item.vel).toEqual([0.125, test.kick, -0.25])
  expect(item.fallDistance).toBe(test.surface ? 3 : 0)

  item.vel = [0.125, test.column === UPWARD ? 2 : -1, -0.25]
  move(w, item, [0, 0, 0])
  expect(item.vel).toEqual([0.125, test.limit, -0.25])
})

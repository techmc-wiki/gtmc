import { expect, it } from "vite-plus/test"

import { fluidHeight, updateWaterState } from "../src/entity/fluid"
import { move } from "../src/entity/move"
import type { Box, Vec3 } from "../src/entity/types"
import { checkpointIdentity } from "../src/graph/identity"
import { createRuleset, Ruleset, StateTable } from "../src/rules"
import { canonicalJson, type Pos } from "../src/wire"
import { FORCE_STATE, World } from "../src/world/world"
import { expectCode } from "./helpers"

function world(ruleset = createRuleset()): World {
  return new World({
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-20, -20, -20], max: [20, 20, 20] },
    placementOffset: [0, 0, 0],
  })
}

function item(w: World, pos: Vec3) {
  const entity = w.spawnEntity({
    kind: "item",
    pos,
    vel: [0, 0, 0],
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
    pickupDelay: 0,
    health: 5,
    ageMod40: 0,
    infiniteAge: false,
    stack: { id: "minecraft:stick", count: 1, tag: null },
  })
  if (entity.kind !== "item") throw new Error("Expected an item")
  return entity
}

const all: Box = [-20, -20, -20, 20, 20, 20]
const f = Math.fround

it("queries sections in signed packed order and appends reentering entities", () => {
  const w = world()
  const negativeYZ = item(w, [0.5, -0.5, -0.5])
  const first = item(w, [0.5, 0.5, 0.5])
  const negativeY = item(w, [0.5, -0.5, 0.5])
  const second = item(w, [0.75, 0.5, 0.5])
  const negativeX = item(w, [-0.5, 0.5, -0.5])
  expect(w.entitiesInBox(all, ["item"])).toEqual([negativeX, first, second, negativeY, negativeYZ])
  move(w, first, [0.1, 0, 0])
  expect(w.entitiesInBox(all, ["item"])).toEqual([negativeX, first, second, negativeY, negativeYZ])
  move(w, first, [-1, 0, 0])
  expect(w.entitiesInBox(all, ["item"])).toEqual([first, negativeX, second, negativeY, negativeYZ])
  move(w, first, [1, 0, 0])
  expect(w.entitiesInBox(all, ["item"])).toEqual([negativeX, second, first, negativeY, negativeYZ])
  expect(w.entitiesInBox([0, 0, 0, 0.125, 1, 1], ["item"])).toEqual([])
})

it("lands an item exactly at the top, zeroing vertical velocity before drag", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:stone"))
  const entity = item(w, [0.5, 1.2, 0.5])
  const free1 = -0.04
  const free2 = free1 * 0.98 - 0.04
  const expected = [
    [1.2 + free1, free1 * 0.98, false],
    [1.2 + free1 + free2, free2 * 0.98, false],
    [1, 0, true],
    [1, 0, true],
  ]
  for (const state of expected) {
    entity.vel = [0, entity.vel[1] - 0.04, 0]
    move(w, entity, entity.vel)
    entity.vel = [0, entity.vel[1] * 0.98, 0]
    expect([entity.pos[1], entity.vel[1], entity.onGround]).toEqual(state)
  }
  expect(entity.fallDistance).toBe(0)
})

it("clips Z before X when the larger Z move swings the box into a wall", () => {
  const w = world()
  w.place([1, 0, 1], w.states.parse("minecraft:stone"))
  const entity = item(w, [0.5, 0, 0.5])
  entity.vel = [0.75, 0, 1]
  move(w, entity, entity.vel)
  expect(entity.pos).toEqual([0.875, 0, 1.5])
  expect(entity.vel).toEqual([0, 0, 1])
})

it("passes through items but stops at the side of a boat obstacle", () => {
  const w = world()
  w.placeEntity({ kind: "obstacle", id: "minecraft:boat", box: [1, 0, 0, 2.375, 0.5625, 1.375] })
  item(w, [0.625, 0, 0.5])
  const entity = item(w, [0.25, 0, 0.5])
  entity.vel = [2, 0, 0]
  move(w, entity, entity.vel)
  expect(entity.pos).toEqual([0.875, 0, 0.5])
  expect(entity.vel).toEqual([0, 0, 0])
})

it.each([
  ["minecraft:stone_slab[type=bottom,waterlogged=false]", 0.5],
  [
    "minecraft:iron_trapdoor[facing=north,half=bottom,open=false,powered=false,waterlogged=false]",
    3 / 16,
  ],
])("lands on the outline of %s", (state, top) => {
  const w = world(new Ruleset([{ id: "minecraft:stone_slab" }, { id: "minecraft:iron_trapdoor" }]))
  w.place([0, 0, 0], w.states.parse(state))
  const entity = item(w, [0.5, 0.75, 0.5])
  move(w, entity, [0, -1, 0])
  expect(entity.pos).toEqual([0.5, top, 0.5])
  expect(entity.onGround).toBe(true)
  expect(entity.supportingBlock).toEqual([0, 0, 0])
})

it("scans intersected blocks X, Y, Z and skips an exact upper face", () => {
  const seen: Pos[] = []
  const w = world(
    new Ruleset([
      {
        id: "minecraft:cobweb",
        behavior: {
          onEntityCollision(_w, p) {
            seen.push(p)
          },
        },
      },
    ]),
  )
  const web = w.states.parse("minecraft:cobweb")
  const inside: Pos[] = [
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
    [0, 1, 1],
    [1, 0, 0],
    [1, 0, 1],
    [1, 1, 0],
    [1, 1, 1],
  ]
  for (const p of [...inside, [2, 0, 0] satisfies Pos]) w.place(p, web)
  const entity = item(w, [1, 0.875, 1])
  move(w, entity, [0, 0, 0])
  expect(seen).toEqual(inside)
  seen.length = 0
  move(w, entity, [0, -0.125, 0])
  expect(seen).toEqual([
    [0, 0, 0],
    [0, 0, 1],
    [1, 0, 0],
    [1, 0, 1],
  ])
})

it("pushes from a full cell toward shallower water and clears fall distance", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:water[level=0]"))
  w.place([1, 0, 0], w.states.parse("minecraft:water[level=4]"))
  const entity = item(w, [0.5, 0.25, 0.5])
  entity.fallDistance = 3
  expect(updateWaterState(w, entity)).toBe(true)
  expect(fluidHeight(entity)).toBe(f(8 / 9) - 0.251)
  expect(entity.vel).toEqual([0.014, 0, 0])
  expect(entity.fallDistance).toBe(0)
})

it("uses the full lower water cell and pulls falling water down beside a solid face", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:water[level=8]"))
  w.place([0, 1, 0], w.states.parse("minecraft:water[level=0]"))
  w.place([1, 1, 0], w.states.parse("minecraft:stone"))
  const entity = item(w, [0.5, 0.9, 0.5])
  expect(updateWaterState(w, entity)).toBe(true)
  expect(fluidHeight(entity)).toBe(1 + f(8 / 9) - 0.901)
  expect(entity.vel).toEqual([0, -0.014, 0])
  move(w, entity, [0, -0.2, 0])
  expect(updateWaterState(w, entity)).toBe(true)
  expect(fluidHeight(entity)).toBe(1 - (0.9 - 0.2 + 0.001))
  expect(entity.vel).toEqual([0, -0.028, 0])
})

it("resets fall distance when a long move crosses a fall-resetting block", () => {
  const w = world(new Ruleset([{ id: "minecraft:cobweb" }]))
  w.place([1, 0, 0], w.states.parse("minecraft:cobweb"))
  const entity = item(w, [0.5, 0, 0.5])
  entity.fallDistance = 2
  move(w, entity, [2, 0, 0])
  expect(entity.pos).toEqual([2.5, 0, 0.5])
  expect(entity.fallDistance).toBe(0)
})

it("rejects changes to static water and the opening of adjacent horizontal or lower cells", () => {
  const w = world()
  const water = w.states.parse("minecraft:water[level=0]")
  const shallow = w.states.parse("minecraft:water[level=4]")
  const stone = w.states.parse("minecraft:stone")
  const p: Pos = [0, 0, 0]
  const beside: Pos = [0, 0, 1]
  const below: Pos = [0, -1, 0]
  const above: Pos = [0, 1, 0]
  expect(
    expectCode(() => w.setBlockState(p, water, FORCE_STATE), "E_UNSUPPORTED_MECHANISM").message,
  ).toContain("water would flow")
  w.place(p, water)
  for (const pos of [beside, below, above]) w.place(pos, stone)
  for (const [pos, replacement] of [
    [p, shallow],
    [p, 0],
    [beside, 0],
    [below, 0],
  ] satisfies [Pos, number][]) {
    expect(
      expectCode(() => w.setBlockState(pos, replacement, FORCE_STATE), "E_UNSUPPORTED_MECHANISM")
        .details.pos,
    ).toEqual(pos)
  }
  expect(w.setBlockState(above, 0, FORCE_STATE)).toBe(true)
  expect(w.fluidAt(p)).toEqual([8, false])
})

it("round-trips tick and section orders and ignores absolute track keys in identity", () => {
  const w = world()
  const p: Vec3 = [0.5, 0.5, 0.5]
  const first = item(w, p)
  const second = item(w, [1.5, 0.5, 0.5])
  const start = w.entry(null).core.entities
  move(w, first, [-2, 0, 0])
  move(w, first, [2, 0, 0])
  const record = w.record()
  const restored = World.restore(w.ctx, record)
  expect(restored.record()).toEqual(record)
  expect(restored.entitiesInBox(all, ["item"])).toEqual([second, first])
  expect(restored.isQuiet()).toBe(false)
  expect(w.entry(null).core.entities).toEqual(start)

  const shifted = world()
  for (let i = 0; i < 4; i++) shifted.removeEntity(item(shifted, p))
  const later = item(shifted, p)
  item(shifted, second.pos)
  move(shifted, later, [-2, 0, 0])
  move(shifted, later, [2, 0, 0])
  expect(shifted.entry(null).core.entities).not.toEqual(start)
  expect(canonicalJson(checkpointIdentity(shifted.record()))).toBe(
    canonicalJson(checkpointIdentity(record)),
  )
  shifted.removeEntity(later)
  expect(shifted.entry(null).core.entities).toEqual([
    { key: 6, kind: "item", pos: second.pos, item: second.stack },
  ])
})

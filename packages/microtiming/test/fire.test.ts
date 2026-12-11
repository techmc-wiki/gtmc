import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { NOTIFY_ALL, World } from "../src/world/world"

const at: Pos = [0, 1, 0]
const below: Pos = [0, 0, 0]
const soulFire = "minecraft:soul_fire"
const soulSoil = "minecraft:soul_soil"
const lava = "minecraft:lava_cauldron"
const water = (level: number) => `minecraft:water_cauldron[level=${level}]`
const box = [-2, -2, -2, 4, 4, 4] as const

function world(block: string) {
  const ruleset = createRuleset()
  const w = new World(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [-3, -3, -3], max: [5, 5, 5] },
      placementOffset: [0, 0, 0],
    },
    {
      pick: () => 0,
      sample: () => Object.assign(new CheckedRandom(0n), { sample: 0, samples: 1 }),
    },
  )
  w.place(at, w.states.parse(block))
  w.place(below, w.states.parse(block === soulFire ? soulSoil : "minecraft:stone"))
  return w
}

function moving(y: number, fireTicks: number, x = 0.5) {
  return {
    pos: [x, y, 0.5] satisfies Vec3,
    vel: [0, 0, 0] satisfies Vec3,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks,
  }
}

function item(w: World, y: number, fireTicks = -1, id = "minecraft:stick") {
  const entity = w.spawnEntity({
    ...moving(y, fireTicks),
    kind: "item",
    stack: { id, count: 1, tag: null },
    health: 5,
    ageMod40: 0,
    pickupDelay: 10,
    infiniteAge: false,
  })
  if (entity.kind !== "item") throw new Error("expected item")
  return entity
}

it("deals soul fire contact damage only on item moves, with burn damage between contacts", () => {
  const w = world(soulFire)
  const stick = item(w, 1)
  const netherite = item(w, 1, -1, "minecraft:netherite_ingot")

  w.step()
  expect(stick).toMatchObject({ fireTicks: 160, health: 3 })
  // Entity.java#baseTick applies onFire at 160; ItemEntity.java#tick skips this grounded move.
  w.step()
  expect(stick).toMatchObject({ fireTicks: 159, health: 2 })
  w.step()
  expect(w.entitiesInBox(box, ["item"])).toEqual([netherite])
  expect(netherite).toMatchObject({ fireTicks: -1, health: 5 })
})

it("breaks a minecart on its third soul fire collision and samples drops at the cart", () => {
  const w = world(soulFire)
  w.place([1, 0, 0], w.states.parse("minecraft:stone"))
  const cart = w.spawnEntity({
    ...moving(1, -1, 1.1),
    kind: "minecart",
    yaw: 0,
    yawFlipped: false,
    wobble: 0,
  })

  // AbstractMinecartEntity.java#tick checks contact after Entity.move already checked it.
  w.step()
  expect(cart).toMatchObject({ fireTicks: 161, wobble: 40 })
  const { events } = w.step()
  expect(w.entitiesInBox(box, ["minecart"])).toEqual([])
  expect(w.entitiesInBox(box, ["item"])).toMatchObject([
    { stack: { id: "minecraft:minecart", count: 1 } },
  ])
  expect(events).toContainEqual(
    expect.objectContaining({ kind: "random.sample", site: "drop", targetPos: [1, 1, 0] }),
  )
})

it("removes soul fire when its supporting soul soil is replaced", () => {
  const w = world(soulFire)
  w.setBlockState(below, w.states.parse("minecraft:stone"), NOTIFY_ALL)
  expect(w.getState(at)).toBe(AIR)
})

it("deals lava cauldron contact damage, then burns the item before the next move", () => {
  const w = world(lava)
  const stick = item(w, 1.5)
  w.step()
  expect(stick).toMatchObject({ fireTicks: 300, health: 1 })
  // Entity.java#baseTick applies onFire at 300: a cauldron is not the lava fluid.
  w.step()
  expect(w.entitiesInBox(box, ["item"])).toEqual([])
  expect(stick).toMatchObject({ fireTicks: 299, health: 0 })
})

it.each([
  [water(2), water(1)],
  [water(1), "minecraft:cauldron"],
])("extinguishes an item touching %s and leaves %s", (before, after) => {
  const w = world(before)
  const stick = item(w, 1.5, 159)
  w.step()
  expect(stick).toMatchObject({ fireTicks: -1, health: 5 })
  expect(w.getState(at)).toBe(w.states.parse(after))
})

it("extinguishes a burning item in water before the burning tick", () => {
  const w = world("minecraft:water[level=0]")
  const stick = item(w, 1.5, 160)
  w.step()
  expect(stick).toMatchObject({ fireTicks: 0, health: 5 })
})

it("uses the cart's previous water contact to put out newly acquired soul fire", () => {
  const w = world(soulFire)
  const cart = w.spawnEntity({
    ...moving(1, -1),
    kind: "minecart",
    yaw: 0,
    yawFlipped: false,
    touchingWater: true,
    wobble: 0,
  })
  // Entity#move extinguishes the first fire contact; the cart's second check ignites it again.
  w.step()
  expect(cart).toMatchObject({ fireTicks: 160, touchingWater: false, wobble: 40 })
})

it.each([
  [water(2), 2],
  [lava, 3],
])("feeds %s into a comparator as %i", (block, output) => {
  const w = world("minecraft:cauldron")
  const read: Pos = [1, 1, 0]
  w.place([1, 0, 0], w.states.parse("minecraft:stone"))
  w.place(read, w.states.parse("minecraft:comparator[facing=west,mode=compare,powered=false]"))
  w.setBlockState(at, w.states.parse(block), NOTIFY_ALL)
  w.step()
  w.step()
  expect(w.getComparatorOutput(read)).toBe(output)
})

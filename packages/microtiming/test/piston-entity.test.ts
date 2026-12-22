import { expect, it } from "vite-plus/test"

import { move } from "../src/entity/move"
import { movePiston, pushPistonEntities } from "../src/entity/piston-push"
import type { Vec3 } from "../src/entity/types"
import { createRuleset, StateTable } from "../src/rules"
import type { PistonMotion } from "../src/rules/registry"
import type { Dir, Pos } from "../src/wire"
import { NOTIFY_ALL, World } from "../src/world/world"

function world(): World {
  const ruleset = createRuleset()
  return new World({
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-3, -3, -3], max: [7, 10, 7] },
    placementOffset: [0, 0, 0],
  })
}

function movingFields(pos: Vec3, onGround = false) {
  return {
    pos,
    onGround,
    vel: [0, 0, 0] satisfies Vec3,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  }
}

function item(w: World, pos: Vec3, onGround = false) {
  const entity = w.spawnEntity({
    ...movingFields(pos, onGround),
    kind: "item",
    pickupDelay: 0,
    health: 5,
    ageMod40: 0,
    infiniteAge: false,
    stack: { id: "minecraft:stick", count: 1, tag: null },
  })
  if (entity.kind !== "item") throw new Error("Expected an item")
  return entity
}

function movingPiston(
  w: World,
  pos: Pos,
  pushed: string,
  facing: Dir,
  source = false,
  extending = true,
): Readonly<PistonMotion> {
  w.place(pos, w.states.parse(`minecraft:moving_piston[facing=${facing},type=normal]`))
  w.addPiston(pos, { pushed: w.states.parse(pushed), facing, extending, source })
  const motion = w.getPiston(pos)
  if (!motion) throw new Error("Expected a moving piston")
  return motion
}

it("launches a resting item upward on slime, then follows the airborne item trajectory", () => {
  const w = world()
  const pos: Pos = [0, 2, 0]
  const motion = movingPiston(w, pos, "minecraft:slime_block", "up")
  const entity = item(w, [0.5, 2, 0.5], true)

  pushPistonEntities(w, pos, motion, 1)
  // The item's bottom starts at the block's top. The piston sweeps 0.5 and adds 0.01.
  let expectedY = 2 + Math.min(0.51, 0.5 + 0.01)
  let expectedVelocity = 1
  expect(entity.pos).toEqual([0.5, expectedY, 0.5])
  expect(entity.vel).toEqual([0, expectedVelocity, 0])

  for (let tick = 0; tick < 4; tick++) {
    // Drive only the airborne part of ItemEntity.tick: gravity, move, then vertical drag.
    entity.vel = [0, entity.vel[1] - 0.04, 0]
    move(w, entity, entity.vel)
    entity.vel = [0, entity.vel[1] * 0.98, 0]

    const displacement = expectedVelocity - 0.04
    expectedY += displacement
    expectedVelocity = displacement * 0.98
    expect(entity.pos[1]).toBeCloseTo(expectedY, 12)
    expect(entity.vel[1]).toBeCloseTo(expectedVelocity, 12)
    expect(entity.onGround).toBe(false)
  }
})

it("launches an item from an upward piston and follows its trajectory until it lands on slime", () => {
  const w = world()
  const lever: Pos = [-1, -2, 0]
  w.place([-1, -3, 0], w.states.parse("minecraft:stone"))
  w.place(lever, w.states.parse("minecraft:lever[face=floor,facing=north,powered=false]"))
  w.place([0, -2, 0], w.states.parse("minecraft:piston[extended=false,facing=up]"))
  w.place([0, -1, 0], w.states.parse("minecraft:slime_block"))
  const entity = item(w, [0.5, 0, 0.5], true)

  w.entry({ id: "extend", type: "lever", at: lever })
  w.step()

  // The item is flush with the old slime top. The first half-block sweep adds 0.01,
  // subject to the per-tick clamp, and sets upward velocity to the direction's offset.
  let y = Math.min(0.5 + 0.01, 0.51)
  let vy = 1
  expect(entity.pos).toEqual([0.5, y, 0.5])
  expect(entity.vel).toEqual([0, vy, 0])
  expect(entity.onGround).toBe(false)

  const slimeTop = 1
  for (let tick = 2; ; tick++) {
    const beforeDrag = vy - 0.04
    const lands = beforeDrag < 0 && y + beforeDrag < slimeTop
    y = lands ? slimeTop : y + beforeDrag
    // Slime reverses a non-living entity's downward speed at 80%, before item drag.
    vy = (lands ? -beforeDrag * 0.8 : beforeDrag) * 0.98

    w.step()

    expect(entity.pos[0], `tick ${tick} x`).toBe(0.5)
    expect(entity.pos[1], `tick ${tick} y`).toBeCloseTo(y, 12)
    expect(entity.pos[2], `tick ${tick} z`).toBe(0.5)
    expect(entity.vel[0], `tick ${tick} vx`).toBe(0)
    expect(entity.vel[1], `tick ${tick} vy`).toBeCloseTo(vy, 12)
    expect(entity.vel[2], `tick ${tick} vz`).toBe(0)
    expect(entity.onGround, `tick ${tick} on ground`).toBe(lands)
    if (lands) break
  }
})

it("moves a minecart by the part of an extending head's sweep that reaches it", () => {
  const w = world()
  const pos: Pos = [1, 0, 0]
  const motion = movingPiston(
    w,
    pos,
    "minecraft:piston_head[facing=east,short=false,type=normal]",
    "east",
    true,
  )
  const cart = w.spawnEntity({
    ...movingFields([1.75, 0, 0.5]),
    kind: "minecart",
    yaw: 0,
    yawFlipped: false,
    wobble: 0,
  })
  if (cart.kind !== "minecart") throw new Error("Expected a minecart")

  pushPistonEntities(w, pos, motion, 1)

  // The plate's leading face advances from x=1 to x=1.5; the cart starts beyond x=1.
  const minX = 1.75 - Math.fround(Math.fround(0.98) / 2)
  expect(cart.pos[0]).toBeCloseTo(1.75 + (1.5 - minX) + 0.01, 12)
})

it("drags a grounded honey rider by the horizontal advance without the push margin", () => {
  const w = world()
  const pos: Pos = [1, 0, 0]
  const motion = movingPiston(w, pos, "minecraft:honey_block", "east")
  const rider = item(w, [0.5, 15 / 16, 0.5], true)
  const airborne = item(w, [0.5, 1, 0.5])

  pushPistonEntities(w, pos, motion, 1)

  // Honey's top is y=15/16, so neither item intersects the solid block's sweep.
  expect(rider.pos).toEqual([1, 15 / 16, 0.5])
  expect(airborne.pos).toEqual([0.5, 1, 0.5])
})

it("lands an item on the half-extended block before it reaches its destination cell", () => {
  const w = world()
  movingPiston(w, [1, 0, 0], "minecraft:stone", "east")
  w.step()
  const entity = item(w, [0.75, 1.5, 0.5])

  move(w, entity, [0, -1, 0])

  // At progress 0.5 the stone occupies x=0.5..1.5 and its top is at y=1.
  expect(entity.pos).toEqual([0.75, 1, 0.5])
  expect(entity.onGround).toBe(true)
})

it("supports snow once a moving block fills the destination's top face", () => {
  const w = world()
  const above: Pos = [1, 1, 0]
  const snow = w.states.parse("minecraft:snow[layers=1]")
  const { canPlaceAt } = w.states.typeOf(snow).behavior
  movingPiston(w, [1, 0, 0], "minecraft:stone", "east")
  w.step()
  expect(canPlaceAt?.(w, above, snow)).toBe(false)
  w.step()
  expect(canPlaceAt?.(w, above, snow)).toBe(true)
  w.place(above, snow)
  w.setBlockState([2, 1, 0], w.states.parse("minecraft:stone"), NOTIFY_ALL)
  expect(w.getState(above)).toBe(snow)
})

it("keeps the retracting source's stationary base and shifted head solid", () => {
  const w = world()
  movingPiston(w, [0, 0, 0], "minecraft:piston[extended=false,facing=east]", "east", true, false)
  w.step()
  const overBase = item(w, [0.25, 1.5, 0.25])
  const overHead = item(w, [1.375, 1.5, 0.25])
  const overGap = item(w, [1, 1.5, 0.25])

  for (const entity of [overBase, overHead, overGap]) move(w, entity, [0, -1, 0])

  // At progress 0.5 the base ends at x=0.75 and the head plate starts at x=1.25.
  // The arm is in z=6/16..10/16, exactly beyond these items' z=3/8 edges.
  expect(overBase.pos[1]).toBe(1)
  expect(overHead.pos[1]).toBe(1)
  expect(overGap.pos[1]).toBe(0.5)
})

it("has no internal collision plane where the retracted head fully joins the base", () => {
  const w = world()
  movingPiston(w, [0, 0, 0], "minecraft:piston[extended=false,facing=east]", "east", true, false)
  w.step()
  w.step()
  const entity = item(w, [0.875, 0.25, 0.25])

  move(w, entity, [-0.5, 0, 0])

  // The base and short plate simplify into a full cube, not two shapes with a seam at x=0.75.
  expect(entity.pos[0]).toBe(0.375)
})

it("ejects an item forward when the retracting head pulls it into the base cell", () => {
  const w = world()
  const pos: Pos = [0, 0, 0]
  const motion = movingPiston(
    w,
    pos,
    "minecraft:piston[extended=false,facing=east]",
    "east",
    true,
    false,
  )
  w.step()
  const entity = item(w, [1.35, 0.45, 0.5])

  pushPistonEntities(w, pos, motion, 2)

  // The plate's west face starts at x=1.25. Its sweep reaches x=0.75, so the first move
  // is (1.35 + 0.125 - 0.75), capped at 0.5, plus 0.01. The base then pushes the item east.
  const west = Math.min(1.35 + 0.125 - 0.75, 0.5) + 0.01
  const east = Math.min(1 - (1.35 - west - 0.125) + 0.01, 0.5) + 0.01
  expect(entity.pos[0]).toBeCloseTo(1.35 - west + east, 12)
})

it("caps cumulative same-tick piston movement at ±0.51 on each axis", () => {
  const w = world()
  const entity = item(w, [0, 0, 0])

  movePiston(w, entity, [0.3, 0, 0])
  movePiston(w, entity, [0.4, 0, 0])
  movePiston(w, entity, [0.1, 0, 0])
  movePiston(w, entity, [0, 0, -0.8])

  expect(entity.pos).toEqual([0.51, 0, -0.51])

  movePiston(w, entity, [-0.8, 0, 0])
  expect(entity.pos[0]).toBeCloseTo(0.51 - 0.8, 12)
  movePiston(w, entity, [-0.8, 0, 0])
  expect(entity.pos[0]).toBeCloseTo(-0.51, 12)
})

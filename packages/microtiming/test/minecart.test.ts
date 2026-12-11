import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"

const stone = { id: "minecraft:stone", count: 1, tag: null }
const f = Math.fround

function world(): World {
  const ruleset = createRuleset()
  return new World(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [-4, -4, -4], max: [16, 8, 8] },
      placementOffset: [0, 0, 0],
    },
    {
      pick: () => 1,
      sample: () => Object.assign(new CheckedRandom(0n), { sample: 0, samples: 1 }),
    },
  )
}

function cartState(pos: Vec3, vel: Vec3) {
  return {
    pos,
    vel,
    yaw: 0,
    yawFlipped: false,
    touchingWater: false,
    wobble: 0,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    fireTicks: -1,
  }
}

function track(w: World, x: number, name: string): void {
  w.place([x, 0, 0], w.states.parse("minecraft:stone"))
  w.place([x, 1, 0], w.states.parse(name))
}

it("accelerates over two energized rails and brakes on the first isolated unpowered rail", () => {
  const w = world()
  const powered = "minecraft:powered_rail[powered=true,shape=east_west,waterlogged=false]"
  const plain = "minecraft:rail[shape=east_west,waterlogged=false]"
  track(w, 0, powered)
  track(w, 1, powered)
  track(w, 2, plain)
  for (let x = 3; x < 7; x++) track(w, x, powered.replace("true", "false"))
  const cart = w.spawnEntity({ kind: "minecart", ...cartState([0.5, 1.0625, 0.5], [0.12, 0, 0]) })
  if (cart.kind !== "minecart") throw new Error("expected minecart")
  w.entry(null)

  let position = 0.5
  let speed = 0.12
  for (let tick = 0; tick < 25; tick++) {
    const rail = Math.floor(position)
    if (rail >= 3) speed = speed < 0.03 ? 0 : speed * 0.5
    position += Math.min(0.4, speed)
    speed *= 0.96
    if (rail < 2) speed += 0.06
    w.step()
    expect(cart.pos[0]).toBeCloseTo(position, 13)
    expect(cart.pos[1]).toBe(1.0625)
    expect(cart.vel[0]).toBeCloseTo(speed, 13)
    expect(cart.vel[1]).toBe(0)
  }
  expect(cart.pos[0]).toBeGreaterThan(3)
  expect(cart.vel[0]).toBe(0)
})

it("runs a detector recheck exactly 20 ticks after power-on and reads the first storage cart", () => {
  const w = world()
  const detector = "minecraft:detector_rail[powered=false,shape=east_west,waterlogged=false]"
  track(w, 0, detector)
  for (let x = 1; x <= 13; x++) track(w, x, "minecraft:rail[shape=east_west,waterlogged=false]")
  const pos: Pos = [0, 1, 0]
  const full = { ...stone, count: 64 }
  const cart = w.spawnEntity({
    kind: "hopper_minecart",
    ...cartState([0.5, 1.0625, 0.5], [0.4, 0, 0]),
    items: [null, full, null, null, null],
    enabled: false,
  })
  if (cart.kind !== "hopper_minecart") throw new Error("expected hopper minecart")
  const analog = () => {
    const state = w.getState(pos)
    return w.states.typeOf(state).behavior.comparatorOutput?.(w, pos, state)
  }
  w.entry(null)
  const first = w.step()
  expect(first.events.find((e) => e.kind === "tileTick.enqueue")).toMatchObject({
    item: { pos, triggerTick: 21 },
  })
  expect(analog()).toBe(Math.floor(f(f(1 / 5) * 14)) + 1)
  const drag = f(f(0.98) + f((15 - 3) * f(0.001)))
  expect(cart.vel[0]).toBeCloseTo(0.4 * drag, 15)
  for (let tick = 2; tick <= 20; tick++) {
    w.step()
    expect(w.states.prop(w.getState(pos), "powered")).toBe("true")
  }
  expect(cart.pos[0]).toBeGreaterThan(2)
  expect(analog()).toBe(0)
  w.step()
  expect(w.states.prop(w.getState(pos), "powered")).toBe("false")
})

it("collects a dropped item in the expanded box of a minecart embedded in stone", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:stone"))
  const cart = w.spawnEntity({
    kind: "hopper_minecart",
    ...cartState([0.5, 0.65, 0.5], [0, 0, 0]),
    items: [null, null, null, null, null],
    enabled: true,
  })
  if (cart.kind !== "hopper_minecart") throw new Error("expected hopper minecart")
  const dropper: Pos = [2, 1, 0]
  const state = w.states.parse("minecraft:dropper[facing=west,triggered=true]")
  w.place(dropper, state)
  w.placeInventory(dropper, ["inventory", [stone, null, null, null, null, null, null, null, null]])
  w.scheduleBlockTick(dropper, w.states.typeOf(state), 1)
  w.entry(null)
  const events = []
  for (let tick = 1; tick <= 8; tick++) events.push(...w.step().events)
  expect(cart.items).toEqual([stone, null, null, null, null])
  expect(
    events
      .filter((e) => e.kind === "entity.spawn" || e.kind === "entity.remove")
      .map((e) => e.kind),
  ).toEqual(["entity.spawn", "entity.remove"])
})

it("pulls one item from the selected hopper minecart, logging the entity's cell as source", () => {
  const w = world()
  const at: Pos = [0, 0, 0]
  w.place(at, w.states.parse("minecraft:hopper[enabled=true,facing=down]"))
  w.placeInventory(at, [
    "hopper",
    [null, null, null, null, null],
    { cooldown: 0, lastTickTime: null },
  ])
  const carts = [
    w.spawnEntity({
      kind: "hopper_minecart",
      ...cartState([-0.1, 1.1, 0.5], [0, 0, 0]),
      items: [stone, null, null, null, null],
      enabled: false,
    }),
    w.spawnEntity({
      kind: "hopper_minecart",
      ...cartState([0.5, 1.1, 0.5], [0, 0, 0]),
      items: [{ ...stone, count: 2 }, null, null, null, null],
      enabled: false,
    }),
  ]
  const [first, second] = carts
  if (first?.kind !== "hopper_minecart" || second?.kind !== "hopper_minecart") {
    throw new Error("expected hopper minecarts")
  }
  w.entry(null)
  const { events } = w.step()
  expect(w.getInventory(at)?.[0]).toEqual(stone)
  expect([first.items[0], second.items[0]]).toEqual([stone, stone])
  expect(events.find((e) => e.kind === "random.pick")).toMatchObject({
    site: "entityInventory",
    weights: [0.5, 0.5],
    outcome: 1,
  })
  expect(events.find((e) => e.kind === "transfer.begin")).toMatchObject({
    sourcePos: [0, 1, 0],
    targetPos: at,
  })
})

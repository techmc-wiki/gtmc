import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"

const stone = { id: "minecraft:stone", count: 1, tag: null }
const f = Math.fround

function world(draws: readonly number[] = [], push = 0.5): World {
  const ruleset = createRuleset()
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-4, -4, -4] satisfies Pos, max: [8, 8, 8] satisfies Pos },
    placementOffset: [0, 0, 0] satisfies Pos,
  }
  return new World(ctx, {
    pick: () => 0,
    sample(site) {
      const random = new CheckedRandom(0n)
      const values = draws.values()
      random.nextDouble = () => {
        const next = values.next()
        if (next.done) throw new Error(`unexpected ${site} draw`)
        return next.value
      }
      random.nextFloat = () => push
      return Object.assign(random, { sample: 0, samples: 1 })
    },
  })
}

function item(w: World, pos: Vec3, vel: Vec3 = [0, 0, 0], count = 1) {
  const entity = w.spawnEntity({
    kind: "item",
    pos,
    vel,
    onGround: false,
    slow: null,
    fallDistance: 0,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
    stack: { ...stone, count },
    ageMod40: 0,
    infiniteAge: false,
    pickupDelay: 0,
    health: 5,
  })
  if (entity.kind !== "item") throw new Error("expected item")
  return entity
}

it("propagates a dropper's constructor and triangular draws into the first four positions", () => {
  const w = world([0.125, 0.25, 0.5, 0.75, 0.25, 0.375, 0.625, 0.25, 0.75])
  const at: Pos = [0, 1, 0]
  const state = w.states.parse("minecraft:dropper[facing=east,triggered=true]")
  w.place(at, state)
  w.placeInventory(at, ["inventory", [stone, null, null, null, null, null, null, null, null]])
  w.scheduleBlockTick(at, w.states.typeOf(state), 1)
  w.entry(null)

  const deviation = 0.0172275 * 6
  let vx = 0.2 + 0.5 * 0.1 + deviation * (0.75 - 0.25)
  let vy = 0.2 + deviation * (0.375 - 0.625)
  let vz = deviation * (0.25 - 0.75)
  let x = 0.5 + 0.7
  let y = 1.5 - 0.15625
  let z = 0.5
  for (let i = 0; i < 4; i++) {
    vy -= 0.04
    x += vx
    y += vy
    z += vz
    vx *= f(0.98)
    vy *= 0.98
    vz *= f(0.98)
    const { core } = w.step()
    expect(core.entities).toEqual([{ key: 1, kind: "item", pos: [x, y, z], item: stone }])
  }
  expect(w.getInventory(at)?.[0]).toBeNull()
})

it("merges ties into the first queried peer, retaining count and maximum pickup delay", () => {
  const w = world()
  const first = item(w, [0.4, 1.5, 0.5], [0, 0, 0], 20)
  const second = item(w, [0.5, 1.5, 0.5], [0, 0, 0], 20)
  const third = item(w, [0.6, 1.5, 0.5], [0, 0, 0], 1)
  first.ageMod40 = 39
  first.pickupDelay = 19
  second.pickupDelay = 5
  third.infiniteAge = true
  w.entry(null)
  const { events } = w.step()
  expect(w.entitiesInBox([-1, 0, -1, 2, 3, 2], ["item"])).toEqual([second, third])
  expect([second.stack.count, second.pickupDelay, third.stack.count]).toEqual([40, 17, 1])
  expect(events.filter((e) => e.kind.startsWith("entity.")).map((e) => e.kind)).toEqual([
    "entity.merge",
    "entity.remove",
  ])
})

it("pushes an enclosed item out without collision, drag callbacks, or on-ground changes", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:stone"))
  const entity = item(w, [0.8, 0.5, 0.5])
  w.entry(null)
  w.step()
  const push = f(f(0.5 * f(0.2)) + f(0.1))
  expect(entity.pos).toEqual([0.8 + push, 0.5 - 0.04 * 0.75, 0.5])
  expect(entity.vel).toEqual([push * f(0.98), -0.04 * 0.75 * 0.98, 0])
  expect(entity.fallDistance).toBe(0)
})

it("falls through a cobweb at 0.04 times 0.05F blocks per tick after contact", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:cobweb"))
  const entity = item(w, [0.5, 0.8, 0.5])
  w.entry(null)
  w.step()
  let y = 0.8 - 0.04
  expect(entity.pos[1]).toBe(y)
  y -= (0.04 * 0.98 + 0.04) * f(0.05)
  w.step()
  expect(entity.pos[1]).toBe(y)
  for (let tick = 0; tick < 2; tick++) {
    y -= 0.04 * f(0.05)
    w.step()
    expect(entity.pos[1]).toBe(y)
    expect(entity.vel[1]).toBe(0)
    expect(entity.fallDistance).toBe(0)
  }
})

it("bounces a falling item on slime at 80 percent of impact speed before air drag", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:slime_block"))
  const entity = item(w, [0.5, 1.2, 0.5], [0, -0.3, 0])
  w.entry(null)
  w.step()
  const bounce = (0.3 + 0.04) * 0.8 * 0.98
  expect(entity.pos[1]).toBe(1)
  expect(entity.vel[1]).toBe(bounce)
  w.step()
  // The initial onGround flag may skip the movement until the next four-tick cadence.
  expect(entity.vel[1]).toBe(bounce - 0.04)
})

it("adds water flow before buoyancy and again after the item moves toward the lower cell", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:water[level=0]"))
  w.place([1, 0, 0], w.states.parse("minecraft:water[level=4]"))
  const entity = item(w, [0.5, 0.25, 0.5])
  w.entry(null)
  w.step()
  const flow = 0.014
  const dx = flow * f(0.99)
  expect(entity.pos).toEqual([0.5 + dx, 0.25 + f(0.0005), 0.5])
  expect(entity.vel).toEqual([dx * f(0.98) + flow, f(0.0005) * 0.98, 0])
})

it("a hopper collision collects the item before the ticker, even with an inventory above", () => {
  const w = world()
  const at: Pos = [0, 0, 0]
  const above: Pos = [0, 1, 0]
  w.place(at, w.states.parse("minecraft:hopper[enabled=true,facing=down]"))
  w.placeInventory(at, [
    "hopper",
    [null, null, null, null, null],
    { cooldown: 0, lastTickTime: null },
  ])
  w.place(above, w.states.parse("minecraft:barrel[facing=up,open=false]"))
  w.placeInventory(above, ["inventory", Array.from({ length: 27 }, () => null)])
  item(w, [0.5, 0.74, 0.5])
  w.entry(null)
  const { events } = w.step()
  expect(w.getInventory(at)?.[0]).toEqual(stone)
  expect(w.getHopperTimer(at)).toEqual({ cooldown: 7, lastTickTime: 1 })
  expect(events.find((e) => e.kind === "entity.remove")).toMatchObject({ targetPos: at })
})

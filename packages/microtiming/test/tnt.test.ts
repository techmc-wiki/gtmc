import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { coldWorld } from "../src/import/cold"
import type { NbtCompound, NbtValue } from "../src/import/nbt"
import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { samePos } from "../src/world/geometry"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"

const TNT = "minecraft:tnt"
const TNT_STATE = "minecraft:tnt[unstable=false]"
const STONE = "minecraft:stone"
const f = Math.fround
const seed = 123n

function context() {
  const ruleset = createRuleset()
  return {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-4, -4, -4] satisfies Pos, max: [8, 8, 8] satisfies Pos },
    placementOffset: [0, 0, 0] satisfies Pos,
  }
}
const moving = {
  fallDistance: 0,
  slow: null,
  supportingBlock: null,
  forceSupportUpdate: false,
  touchingWater: false,
  fireTicks: -1,
}

function world(dispenserNoItemCost = false) {
  return new World(
    {
      ...context(),
      carpet: {
        hopperCounters: false,
        hopperCountersUnlimitedSpeed: false,
        hopperNoItemCost: false,
        dispenserNoItemCost,
        dropperNoItemCost: false,
        explosionNoBlockDamage: false,
        redstoneTorchNoBurnout: false,
        leavesNoDecay: false,
      },
    },
    {
      pick: () => 0,
      sample: () => Object.assign(new CheckedRandom(seed), { sample: 0, samples: 1 }),
    },
  )
}

function onlyTnt(w: World) {
  const [tnt, ...others] = w.entitiesInBox([-4, -4, -4, 9, 9, 9], ["tnt"])
  if (tnt?.kind !== "tnt" || others.length) throw new Error("expected exactly one primed TNT")
  return tnt
}

function launchVelocity(random: CheckedRandom): Vec3 {
  const angle = random.nextDouble() * f(2 * Math.PI)
  return [-Math.sin(angle) * 0.02, f(0.2), -Math.cos(angle) * 0.02]
}

function expectFirstLaunchTick(w: World, [x, y, z]: Pos) {
  const [vx, vy, vz] = launchVelocity(new CheckedRandom(seed))
  const tnt = onlyTnt(w)
  // Scheduled block ticks run before entities: the fresh fuse and launch velocity have ticked once.
  expect(tnt.pos).toEqual([x + 0.5 + vx, y + (vy - 0.04), z + 0.5 + vz])
  expect(tnt.vel).toEqual([vx * 0.98, (vy - 0.04) * 0.98, vz * 0.98])
  expect(tnt.fuse).toBe(79)
}

it("primes from a torch's scheduled tick, then sends TNT NC before PP", () => {
  const w = world()
  const pos: Pos = [0, 1, 0]
  const torch: Pos = [-1, 1, 0]
  const off = w.states.parse("minecraft:redstone_torch[lit=false]")
  w.place([-1, 0, 0], w.states.parse(STONE))
  w.place(torch, off)
  w.place(pos, w.states.parse(TNT_STATE))
  w.scheduleBlockTick(torch, w.states.typeOf(off), 1)
  w.entry(null)

  const { events } = w.step()
  expect(w.getState(pos)).toBe(AIR)
  expectFirstLaunchTick(w, pos)
  expect(
    events.flatMap<readonly unknown[]>((event) => {
      if (event.kind === "random.sample") return [[event.site, event.targetPos]]
      if (event.kind === "entity.spawn") return [[event.entityKind, event.targetPos]]
      if (event.kind === "world.write" && event.targetPos && samePos(event.targetPos, pos)) {
        return [[event.before.state, event.after.state, event.flags]]
      }
      if (event.kind === "nc.dispatch" && event.sourceBlock === TNT) {
        return [["nc", event.directionFromCore]]
      }
      if (event.kind === "pp.respond.begin" && event.updateCore && samePos(event.updateCore, pos)) {
        return [["pp", event.directionFromCore]]
      }
      return []
    }),
  ).toEqual([
    ["tntPrime", pos],
    ["tnt", pos],
    [TNT_STATE, null, 3],
    ["nc", "west"],
    ["nc", "east"],
    ["nc", "down"],
    ["nc", "up"],
    ["nc", "north"],
    ["nc", "south"],
    ["pp", "west"],
    ["pp", "east"],
    ["pp", "north"],
    ["pp", "south"],
    ["pp", "down"],
    ["pp", "up"],
  ])
})

it("primes an unstable TNT block as it lands in an already powered cell", () => {
  const w = world()
  const pos: Pos = [1, 1, 0]
  w.place([2, 1, 0], w.states.parse("minecraft:redstone_block"))
  w.place(pos, w.states.parse("minecraft:moving_piston[facing=east,type=normal]"))
  w.addPiston(pos, {
    pushed: w.states.parse("minecraft:tnt[unstable=true]"),
    facing: "east",
    extending: true,
    source: false,
  })
  w.entry(null)
  w.step()
  w.step()
  const { core } = w.step()
  expect(
    core.writes.filter((write) => samePos(write.pos, pos)).map((write) => write.state),
  ).toEqual(["minecraft:tnt[unstable=true]", null])
  expect(onlyTnt(w)).toMatchObject({
    pos: [1.5, 1, 0.5],
    vel: launchVelocity(new CheckedRandom(seed)),
    fuse: 80,
  })
})

it.each([
  { y: 2, onGround: false, drag: 0.98 },
  { y: 1, onGround: true, drag: 0.98 * 0.7 },
])(
  "ticks TNT at y=$y to fuse one with the vanilla trajectory and drag",
  ({ y, onGround, drag }) => {
    const w = world()
    w.place([0, 0, 0], w.states.parse(STONE))
    w.placeEntity({
      ...moving,
      kind: "tnt",
      pos: [0.5, y, 0.5],
      vel: [0.05, 0, 0],
      onGround,
      fuse: 4,
    })
    w.entry(null)
    let x = 0.5
    let vx = 0.05
    let vy = 0
    for (const fuse of [3, 2, 1]) {
      w.step()
      x += vx
      vx *= drag
      if (!onGround) {
        y += vy - 0.04
        vy = (vy - 0.04) * 0.98
      }
      const tnt = onlyTnt(w)
      expect(tnt.pos).toEqual([x, y, 0.5])
      expect(tnt.vel[0]).toBeCloseTo(vx, 15)
      expect(tnt.vel[1]).toBeCloseTo(vy, 15)
      expect(tnt).toMatchObject({ onGround, fuse })
    }
  },
)

it("uses the block velocity multiplier while crossing a rail over honey", () => {
  const w = world()
  w.place([0, 0, 0], w.states.parse("minecraft:honey_block"))
  w.place([0, 1, 0], w.states.parse("minecraft:rail[shape=east_west,waterlogged=false]"))
  w.placeEntity({
    ...moving,
    kind: "tnt",
    pos: [0.5, 1.125, 0.5],
    vel: [0.05, 0, 0],
    onGround: false,
    fuse: 10,
  })
  w.entry(null)
  w.step()
  expect(onlyTnt(w).vel[0]).toBeCloseTo(0.05 * f(0.4) * 0.98, 15)
})

it("ignores a minecart but clips against a boat's collision box", () => {
  const w = world()
  w.placeEntity({
    ...moving,
    kind: "tnt",
    pos: [0.5, 2, 0.5],
    vel: [0.2, 0, 0],
    onGround: false,
    fuse: 10,
  })
  w.placeEntity({
    ...moving,
    onGround: false,
    kind: "minecart",
    pos: [1.5, 2, 0.5],
    vel: [0, 0, 0],
    yaw: 0,
    yawFlipped: false,
    wobble: 0,
  })
  w.placeEntity({
    kind: "obstacle",
    id: "minecraft:boat",
    box: [1.1, 1.5, 0, 2.475, 2.0625, 1.375],
  })
  w.entry(null)
  w.step()
  expect(onlyTnt(w).pos[0]).toBeCloseTo(1.1 - f(f(0.98) / 2), 12)
})

it("moves primed TNT with the swept face of an extending piston", () => {
  const w = world()
  const pos: Pos = [1, 1, 0]
  w.place([1, 0, 0], w.states.parse(STONE))
  w.place(pos, w.states.parse("minecraft:moving_piston[facing=east,type=normal]"))
  w.addPiston(pos, {
    pushed: w.states.parse("minecraft:piston_head[facing=east,short=false,type=normal]"),
    facing: "east",
    extending: true,
    source: true,
  })
  w.placeEntity({
    ...moving,
    kind: "tnt",
    pos: [1.75, 1, 0.5],
    vel: [0, 0, 0],
    onGround: true,
    fuse: 10,
  })
  w.entry(null)
  w.step()
  // The leading face reaches x=1.5; the TNT's near face clears it by 0.01.
  expect(onlyTnt(w).pos[0]).toBeCloseTo(1.5 + f(f(0.98) / 2) + 0.01, 12)
})

it.each([false, true])(
  "dispenses TNT in slot write order with dispenserNoItemCost=%s",
  (noCost) => {
    const w = world(noCost)
    const pos: Pos = [0, 1, 0]
    const target: Pos = [1, 1, 0]
    const dispenser = w.states.parse("minecraft:dispenser[facing=east,triggered=true]")
    w.place(pos, dispenser)
    w.placeInventory(pos, [
      "inventory",
      [{ id: TNT, count: 2, tag: null }, ...Array<null>(8).fill(null)],
    ])
    w.scheduleBlockTick(pos, w.states.typeOf(dispenser), 1)
    w.entry(null)

    const { events } = w.step()
    expectFirstLaunchTick(w, target)
    expect(w.getInventory(pos)?.[0]).toEqual({ id: TNT, count: noCost ? 2 : 1, tag: null })
    expect(
      events.flatMap<readonly unknown[]>((event) => {
        if (event.kind === "dispense") return [[event.kind, event.slot]]
        if (event.kind === "random.sample") return [[event.site, event.targetPos]]
        if (event.kind === "entity.spawn" || event.kind === "world.inventory") {
          return [[event.kind, event.targetPos]]
        }
        return []
      }),
    ).toEqual([
      ["dispense", 0],
      ["tntPrime", target],
      ["entity.spawn", target],
      ...(noCost ? [] : [["world.inventory", pos]]),
    ])
  },
)

it.each([23, undefined])("imports short Fuse=%s and the common entity fields", (fuse) => {
  const nbt: NbtCompound = new Map<string, NbtValue>([
    ["id", TNT],
    ["Pos", [0.5, 1, 0.5].map((value) => ({ type: 6 as const, value }))],
    ["Motion", [0.125, 0.25, -0.125].map((value) => ({ type: 6 as const, value }))],
    ["OnGround", { type: 1, value: 1 }],
    ["FallDistance", { type: 5, value: 2.5 }],
  ])
  if (fuse !== undefined) nbt.set("Fuse", { type: 2, value: fuse })
  const w = coldWorld(context(), {
    regions: [
      {
        name: "test",
        min: [0, 0, 0],
        position: [0, 0, 0],
        size: [1, 2, 1],
        palette: [{ name: "minecraft:air", properties: {} }],
        paletteIndex: () => 0,
        tileEntities: [],
        entities: [{ nbt, nbtPath: ".Regions.test.Entities[0]" }],
        pendingTicks: 0,
      },
    ],
  })
  expect(onlyTnt(w)).toMatchObject({
    pos: [0.5, 1, 0.5],
    vel: [0.125, 0.25, -0.125],
    onGround: true,
    fallDistance: 2.5,
    fuse: fuse ?? 0,
  })
})

it("uses the explosion stream for the launch and then the shortened fuse", () => {
  const w = world()
  const behavior = w.states.typeOf(w.states.parse(TNT_STATE)).behavior
  const prime = behavior.onDestroyedByExplosion
  if (!prime) throw new Error("expected TNT to chain-prime")
  const expected = new CheckedRandom(seed)
  const vel = launchVelocity(expected)
  const fuse = expected.nextInt(20) + 10
  prime(w, [0, 1, 0], new CheckedRandom(seed))
  expect(onlyTnt(w)).toMatchObject({ pos: [0.5, 1, 0.5], vel, fuse })
  expect(w.entry(null).events.map((event) => event.kind)).toEqual(["entity.spawn"])
})

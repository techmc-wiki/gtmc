import { expect, it, vi } from "vite-plus/test"

import { dropEntityStack } from "../src/entity/drop"
import { parseSidecar } from "../src/import/sidecar"
import { createRuleset, StateTable } from "../src/rules"
import type { ItemStack, Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { NOTIFY_ALL, World } from "../src/world/world"
import { BOUNDS, expectCode } from "./helpers"
import { json } from "./litematic"

const base: Pos = [5, 65, 5]
const front: Pos = [6, 65, 5]
const support: Pos = [6, 64, 5]
const lever: Pos = [4, 65, 5]
const stone = "minecraft:stone"
const torch = "minecraft:redstone_torch[lit=true]"
const seed = 123n
const item = (id: string, count = 1): ItemStack => ({ id: `minecraft:${id}`, count, tag: null })

function placed(cells: readonly (readonly [Pos, string])[], doTileDrops = true) {
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const w = new World(
    {
      ruleset,
      states,
      bounds: BOUNDS,
      placementOffset: [0, 0, 0],
      gamerules: { doTileDrops, randomTickSpeed: 3 },
    },
    {
      pick() {
        throw new Error("unexpected loot pick")
      },
      sample(site) {
        expect(site).toBe("drop")
        return Object.assign(new CheckedRandom(seed), { sample: 0, samples: 1 })
      },
    },
  )
  for (const [pos, state] of cells) w.place(pos, states.parse(state))
  return w
}

it("spawns piston-destroyed redstone torch loot before the air write", () => {
  const w = placed([
    [base, "minecraft:piston[extended=false,facing=east]"],
    [front, torch],
    [support, stone],
    [lever, "minecraft:lever[face=floor,facing=north,powered=false]"],
    [[4, 64, 5], stone],
  ])
  const spawn = vi.spyOn(w, "spawnEntity")
  w.entry({ id: "flip", at: lever, type: "lever" })
  const { events } = w.step()
  expect(
    events.filter(
      (e) =>
        e.kind === "entity.spawn" ||
        e.kind === "random.sample" ||
        (e.kind === "world.write" && e.after.state === null),
    ),
  ).toMatchObject([
    { kind: "random.sample", site: "drop", targetPos: front },
    { kind: "entity.spawn", item: item("redstone_torch"), targetPos: front },
    { kind: "world.write", before: { state: torch }, after: { state: null }, targetPos: front },
  ])
  const r = new CheckedRandom(seed)
  const offset = () => r.nextDouble() / 2 - 0.25
  const pos = [6.5 + offset(), 65.5 + offset() - 0.125, 5.5 + offset()]
  const vel = [r.nextDouble() * 0.2 - 0.1, 0.2, r.nextDouble() * 0.2 - 0.1]
  expect(spawn.mock.calls).toEqual([[expect.objectContaining({ pos, vel, pickupDelay: 10 })]])
})

it("drops wire loot before removal and neighbor notifications", () => {
  const w = placed([
    [front, "minecraft:redstone_wire[east=none,north=none,power=0,south=none,west=none]"],
    [support, stone],
  ])
  w.breakBlock(support, false, 512)
  const { events } = w.entry(null)
  const spawn = events.findIndex(
    (e) => e.kind === "entity.spawn" && e.item?.id === "minecraft:redstone",
  )
  const write = events.findIndex(
    (e) => e.kind === "world.write" && e.before.state?.startsWith("minecraft:redstone_wire"),
  )
  const notify = events.findIndex(
    (e) =>
      e.kind === "nc.call" &&
      e.callSite === "set_block_state" &&
      e.updateCore?.join() === front.join(),
  )
  expect(spawn).toBeGreaterThanOrEqual(0)
  expect(write).toBeGreaterThan(spawn)
  expect(notify).toBeGreaterThan(write)
})

it("keeps water when a waterlogged rail loses support", () => {
  const w = placed([
    [front, "minecraft:rail[shape=east_west,waterlogged=true]"],
    [support, stone],
  ])
  w.setBlockState(
    support,
    w.states.parse("minecraft:stone_slab[type=bottom,waterlogged=false]"),
    NOTIFY_ALL,
  )
  expect(w.entry(null).core.delta).toContainEqual({ pos: front, state: "minecraft:water[level=0]" })
  expect(w.record().entities).toEqual([expect.objectContaining({ stack: item("rail") })])
})

it("scatters a replaced hopper's inventory even when block loot is off", () => {
  const w = placed(
    [
      [front, "minecraft:hopper[enabled=true,facing=down]"],
      [[6, 65, 4], "minecraft:comparator[facing=south,mode=compare,powered=true]"],
      [[6, 64, 4], stone],
    ],
    false,
  )
  w.placeComparatorOutput([6, 65, 4], 2)
  const stacks = [null, item("stone", 32), null, item("redstone", 2), null]
  w.placeInventory(front, ["hopper", stacks, { cooldown: 0, lastTickTime: null }])
  w.setBlockState(front, w.states.parse(stone), NOTIFY_ALL)
  const { events } = w.entry(null)
  const comparator = events.findIndex(
    (e) => e.kind === "nc.call" && e.callSite === "update_comparators",
  )
  expect(comparator).toBeGreaterThan(0)
  expect(events.slice(0, comparator).map((e) => e.kind)).toEqual([
    "world.write",
    "random.sample",
    "entity.spawn",
    "entity.spawn",
    "entity.spawn",
  ])
  const r = new CheckedRandom(seed)
  const expected = []
  for (const stack of stacks) {
    const pos = [
      6 + r.nextDouble() * 0.75 + 0.125,
      65 + r.nextDouble() * 0.75,
      5 + r.nextDouble() * 0.75 + 0.125,
    ]
    if (stack === null) continue
    let remaining = stack.count
    while (remaining > 0) {
      const count = Math.min(remaining, r.nextInt(21) + 10)
      remaining -= count
      r.nextDouble()
      r.nextDouble()
      const triangular = () => 0.11485000171139836 * (r.nextDouble() - r.nextDouble())
      expected.push(
        expect.objectContaining({
          pos,
          vel: [triangular(), 0.2 + triangular(), triangular()],
          stack: { ...stack, count },
          pickupDelay: 0,
        }),
      )
    }
  }
  expect(w.record().entities).toEqual(expected)
})

it("drops an entity's stack at its exact position with default pickup delay", () => {
  const w = placed([], false)
  const pos = [5.125, 65.5, 5.75] as const
  const source = w.spawnEntity({
    kind: "tnt",
    pos,
    vel: [0, 0, 0],
    fuse: 1,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  })
  if (source.kind !== "tnt") throw new Error("expected TNT")
  dropEntityStack(w, source, item("minecart"), new CheckedRandom(seed))
  const r = new CheckedRandom(seed)
  expect(w.record().entities?.[1]).toMatchObject({
    pos,
    vel: [r.nextDouble() * 0.2 - 0.1, 0.2, r.nextDouble() * 0.2 - 0.1],
    stack: item("minecart"),
    pickupDelay: 10,
  })
})

it("disables both loot picks and drop streams with doTileDrops off", () => {
  const w = placed(
    [
      [front, "minecraft:redstone_ore[lit=false]"],
      [base, stone],
    ],
    false,
  )
  w.breakBlock(front, true, 512)
  w.breakBlock(base, true, 512)
  const { events } = w.entry(null)
  expect(events.filter((e) => e.kind.startsWith("random.") || e.kind === "entity.spawn")).toEqual(
    [],
  )
})

it.each([
  { gamerules: { keepInventory: true }, key: "keepInventory" },
  { gamerules: { doTileDrops: 1 }, key: "doTileDrops" },
])("rejects an invalid gamerule at /gamerules/$key", ({ gamerules, key }) => {
  const parse = () =>
    parseSidecar(
      json({ bounds: BOUNDS, defaultRoot: "cold", nodes: { cold: { stop: true } }, gamerules }),
    )
  expect(expectCode(parse, "E_INTERACTION_SCHEMA").details.pointer).toBe(`/gamerules/${key}`)
})

import { expect, it } from "vite-plus/test"

import type { Vec3 } from "../src/entity/types"
import { parseSidecar } from "../src/import/sidecar"
import { AIR, createRuleset, StateTable } from "../src/rules"
import { EMPTY_SHULKER_TAG } from "../src/rules/loot"
import type { ItemStack, Pos } from "../src/wire"
import { buildTrace } from "../src/wire/trace"
import { formatTraceText } from "../src/wire/trace-format"
import { buildSteps, buildTraceView } from "../src/wire/trace-view"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"

const f = Math.fround
const origin: Vec3 = [0.5, 2.5 + f(0.98) * 0.0625, 0.5]
const sourcePos: Vec3 = [0.5, 2.5, 0.5]
const stone = "minecraft:stone"
const glass = "minecraft:glass"
const obsidian = "minecraft:obsidian"
const water = "minecraft:water[level=0]"
const tnt = "minecraft:tnt[unstable=false]"
const all: readonly [number, number, number, number, number, number] = [-12, -10, -12, 13, 13, 13]

function world(explosionNoBlockDamage = false, doTileDrops = true, seed = 123n) {
  const { carpet, gamerules } = parseSidecar(
    Buffer.from(
      JSON.stringify({
        bounds: { min: [-12, -10, -12], max: [12, 12, 12] },
        defaultRoot: "start",
        actions: { p: { type: "button", at: [0, 0, 0] } },
        nodes: { start: { on: { p: { to: "start" } } } },
        rules: { explosionNoBlockDamage },
        gamerules: { doTileDrops },
      }),
    ),
  )
  const ruleset = createRuleset()
  return new World(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [-12, -10, -12], max: [12, 12, 12] },
      placementOffset: [0, 0, 0],
      carpet,
      gamerules,
    },
    {
      pick: () => 0,
      sample: () => Object.assign(new CheckedRandom(seed), { sample: 0, samples: 1 }),
    },
  )
}

function moving(pos: Vec3) {
  return {
    pos,
    vel: [0, 0.04, 0] satisfies Vec3,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  }
}

function fuse(w: World) {
  w.placeEntity({ ...moving(sourcePos), kind: "tnt", fuse: 1 })
}

function block(w: World, pos: Pos, state: string) {
  w.place(pos, w.states.parse(state))
}

function stack(id: string, count = 1, tag: string | null = null): ItemStack {
  return { id: `minecraft:${id}`, count, tag }
}

function item(w: World, pos: Vec3, itemStack: ItemStack) {
  w.placeEntity({
    ...moving(pos),
    kind: "item",
    stack: itemStack,
    health: 5,
    ageMod40: 0,
    pickupDelay: 10,
    infiniteAge: false,
  })
}

function cart(w: World, pos: Vec3, items?: (ItemStack | null)[]) {
  const base = { ...moving(pos), yaw: 0, yawFlipped: false, wobble: 0 }
  w.placeEntity(
    items
      ? { ...base, kind: "hopper_minecart", items, enabled: true }
      : { ...base, kind: "minecart" },
  )
}

it.each([0n, 123n, -42n])(
  "destroys nearby glass and stone, but not obsidian or water (seed %s)",
  (seed) => {
    const w = world(false, true, seed)
    block(w, [1, 2, 0], stone)
    block(w, [-1, 2, 0], stone)
    block(w, [0, 2, 1], glass)
    block(w, [0, 2, -1], obsidian)
    block(w, [2, 2, 2], water)
    fuse(w)
    const entry = w.entry(null)
    const frame = w.step()
    expect(w.getState([1, 2, 0])).toBe(AIR)
    expect(w.getState([-1, 2, 0])).toBe(AIR)
    expect(w.getState([0, 2, 1])).toBe(AIR)
    expect(w.states.get(w.getState([0, 2, -1])).name).toBe(obsidian)
    expect(w.states.get(w.getState([2, 2, 2])).name).toBe(water)

    const [drop] = w.entitiesInBox(all, ["item"])
    if (drop?.kind !== "item") throw new Error("expected merged cobblestone drop")
    expect(drop.stack).toEqual(stack("cobblestone", 2))
    expect(drop.pickupDelay).toBe(10)
    const { events } = frame
    const begin = events.find((e) => e.kind === "explosion.begin")
    if (!begin) throw new Error("expected explosion scope")
    expect(begin).toMatchObject({ origin, power: 4, phase: "entities" })
    const parent = [1, begin.seq]
    const writes = events.filter((e) => e.kind === "world.write")
    const spawn = events.find((e) => e.kind === "entity.spawn")
    const end = events.find((e) => e.kind === "explosion.end")
    expect(writes).toHaveLength(3)
    expect(writes.every((e) => e.parent?.join() === parent.join() && e.flags === 3)).toBe(true)
    expect(spawn).toMatchObject({ parent, kind: "entity.spawn", item: stack("cobblestone", 2) })
    expect(spawn?.seq).toBeGreaterThan(writes.at(-1)?.seq ?? Infinity)
    expect(end?.seq).toBeGreaterThan(spawn?.seq ?? Infinity)
    const at = writes.find((e) => e.before.state === stone)?.targetPos
    if (!at) throw new Error("expected first stone removal")
    const [x, y, z] = drop.pos
    expect(x).toBeGreaterThanOrEqual(at[0] + 0.25)
    expect(x).toBeLessThan(at[0] + 0.75)
    expect(y).toBeGreaterThanOrEqual(at[1] + 0.125)
    expect(y).toBeLessThan(at[1] + 0.625)
    expect(z).toBeGreaterThanOrEqual(at[2] + 0.25)
    expect(z).toBeLessThan(at[2] + 0.75)

    const trace = buildTrace(
      { entryFrame: entry.core, frames: [frame.core] },
      { entryFrame: entry.events, frames: [events] },
    )
    expect(buildSteps(trace).filter((s) => s.kind.startsWith("explosion."))).toMatchObject([
      { kind: "explosion.begin", effective: true, pos: [0, 2, 0] },
      { kind: "explosion.end", effective: true, pos: [0, 2, 0] },
    ])
    expect(formatTraceText(buildTraceView(trace), { lang: "en", effectiveOnly: true })).toContain(
      `Explosion (0.5,${origin[1]},0.5) (power 4)`,
    )
  },
)

it("primes a neighboring TNT only after writing air and does not tick it yet", () => {
  const w = world()
  block(w, [1, 2, 0], tnt)
  fuse(w)
  w.entry(null)
  const { events } = w.step()
  const [chained] = w.entitiesInBox(all, ["tnt"])
  expect(chained).toMatchObject({ pos: [1.5, 2, 0.5] })
  if (chained?.kind !== "tnt") throw new Error("expected primed TNT")
  expect(chained.fuse).toBeGreaterThanOrEqual(10)
  expect(chained.fuse).toBeLessThanOrEqual(29)
  const begin = events.find((e) => e.kind === "explosion.begin")
  const write = events.find((e) => e.kind === "world.write")
  expect(write).toMatchObject({ before: { state: tnt }, after: { state: null } })
  const spawn = events.find((e) => e.kind === "entity.spawn")
  expect(spawn).toMatchObject({ parent: [1, begin?.seq], entityKind: "tnt" })
  expect(spawn?.seq).toBeGreaterThan(write?.seq ?? Infinity)
})

it("damages and knocks back items, without damaging the nether star", () => {
  const w = world(true)
  block(w, [0, 2, 1], tnt)
  item(w, [0, origin[1], 0.5], stack("stick"))
  item(w, [1.25, origin[1], 0.5], stack("nether_star"))
  // Exactly on the origin's Y plane: distance 7.25, impact 3/32, damage 3.
  item(w, [7.75, origin[1], 0.5], stack("coal"))
  fuse(w)
  w.entry(null)
  const { events } = w.step()
  expect(events.some((e) => e.kind === "random.sample" && e.site === "explosion")).toBe(false)
  expect(events.filter((e) => e.kind === "world.write" || e.kind === "entity.spawn")).toEqual([])
  expect(w.states.get(w.getState([0, 2, 1])).name).toBe(tnt)
  const items = w.entitiesInBox(all, ["item"])
  expect(items.map((e) => e.kind === "item" && [e.stack.id, e.health])).toEqual([
    ["minecraft:nether_star", 5],
    ["minecraft:coal", 2],
  ])
  const distant = items[1]
  if (distant?.kind !== "item") throw new Error("expected distant item")
  const eye = f(0.25 * f(0.85))
  const direction = Math.sqrt(7.25 ** 2 + eye ** 2)
  expect(distant.vel).toEqual([(7.25 / direction) * (3 / 32), (eye / direction) * (3 / 32), 0])
  expect(items[0]?.kind === "item" && items[0].vel[0]).toBeGreaterThan(0)
})

it("uses collision shapes before breaking blocks and ignores water for exposure", () => {
  const w = world()
  block(w, [0, 2, -1], glass)
  block(w, [1, 2, 0], water)
  item(w, [0.5, origin[1], -2.5], stack("stick"))
  item(w, [2.5, origin[1], 0.5], stack("coal"))
  fuse(w)
  w.entry(null)
  w.step()
  expect(w.getState([0, 2, -1])).toBe(AIR)
  expect(w.entitiesInBox(all, ["item"])).toMatchObject([
    { kind: "item", stack: stack("stick"), health: 4, vel: [0, 0, 0] },
  ])
})

it("scatters a hopper cart before dropping the cart item, and also breaks a plain minecart", () => {
  const w = world(true, false)
  const hopperPos: Vec3 = [1.5, 2.5, 0.5]
  const cartPos: Vec3 = [0.5, 2.5, 1.8]
  fuse(w)
  cart(w, hopperPos, [null, stack("stick", 9), null, null, null])
  cart(w, cartPos)
  w.entry(null)
  // The first scatter draws three position doubles per slot, even for the empty first slot.
  const r = new CheckedRandom(123n)
  for (let i = 0; i < 3; i++) r.nextDouble()
  const scatterPos = [
    1 + r.nextDouble() * 0.75 + 0.125,
    2 + r.nextDouble() * 0.75,
    r.nextDouble() * 0.75 + 0.125,
  ]
  r.nextInt(21)
  r.nextDouble()
  r.nextDouble()
  const d = 0.11485000171139836
  const scatterVel = [
    d * (r.nextDouble() - r.nextDouble()),
    0.2 + d * (r.nextDouble() - r.nextDouble()),
    d * (r.nextDouble() - r.nextDouble()),
  ]
  for (let i = 0; i < 9; i++) r.nextDouble()
  const hopperVel = [r.nextDouble() * 0.2 - 0.1, 0.2, r.nextDouble() * 0.2 - 0.1]
  for (let i = 0; i < 15; i++) r.nextDouble() // The second scatter visits five empty slots.
  const cartVel = [r.nextDouble() * 0.2 - 0.1, 0.2, r.nextDouble() * 0.2 - 0.1]

  const { events } = w.step()
  expect(events.flatMap((e) => (e.kind === "entity.spawn" ? [e.item] : []))).toEqual([
    stack("stick", 9),
    stack("hopper_minecart"),
    stack("minecart"),
  ])
  expect(w.record().entities).toMatchObject([
    { kind: "item", pos: scatterPos, vel: scatterVel, pickupDelay: 0 },
    { kind: "item", pos: hopperPos, vel: hopperVel, pickupDelay: 10 },
    { kind: "item", pos: cartPos, vel: cartVel, pickupDelay: 10 },
  ])
})

it("decays a surviving cart's explosion wobble by one per tick", () => {
  const w = world(true)
  cart(w, [7.75, origin[1], 0.5])
  fuse(w)
  w.entry(null)
  w.step()
  const [survivor] = w.entitiesInBox(all, ["minecart"])
  if (survivor?.kind !== "minecart") throw new Error("expected surviving cart")
  expect(survivor.wobble).toBe(30) // 3 damage at distance 7.25.
  w.step()
  expect(survivor.wobble).toBe(29)
  w.step()
  expect(survivor.wobble).toBe(28)
})

it("destroys blocks without evaluating or spawning their loot when tile drops are disabled", () => {
  const w = world(false, false)
  block(w, [1, 2, 0], "minecraft:redstone_ore[lit=false]")
  fuse(w)
  w.entry(null)
  const { events } = w.step()
  expect(w.getState([1, 2, 0])).toBe(AIR)
  expect(events.filter((e) => e.kind === "entity.spawn" || e.kind === "random.pick")).toEqual([])
})

it("rejects an explosion reaching a boat before damaging other targets", () => {
  const w = world()
  fuse(w)
  item(w, [1.25, origin[1], 0.5], stack("stick"))
  w.placeEntity({ kind: "obstacle", id: "minecraft:boat", box: [0, 2, 5, 1.375, 2.5625, 6.375] })
  w.entry(null)
  expect(() => w.step()).toThrowError(
    expect.objectContaining({
      code: "E_UNSUPPORTED_MECHANISM",
      message: "E_UNSUPPORTED_MECHANISM: explosion reaching an unsupported entity",
    }),
  )
  expect(w.entitiesInBox(all, ["item"])).toMatchObject([
    { kind: "item", health: 5, vel: [0, 0.04, 0] },
  ])
})

it("rejects blast damage that would let still water flow", () => {
  const w = world()
  block(w, [1, 2, 0], stone)
  block(w, [2, 2, 0], water)
  fuse(w)
  w.entry(null)
  expect(() => w.step()).toThrowError(
    expect.objectContaining({
      code: "E_UNSUPPORTED_MECHANISM",
      message: "E_UNSUPPORTED_MECHANISM: water would flow",
    }),
  )
})

it("drops the carried block and removes its piston motion", () => {
  const w = world()
  const pos: Pos = [1, 2, 0]
  block(w, pos, "minecraft:moving_piston[facing=east,type=normal]")
  w.addPiston(pos, {
    pushed: w.states.parse(stone),
    facing: "east",
    extending: true,
    source: false,
  })
  fuse(w)
  w.entry(null)
  w.step()
  expect(w.getState(pos)).toBe(AIR)
  expect(w.getPiston(pos)).toBeNull()
  expect(w.entitiesInBox(all, ["item"])).toMatchObject([{ stack: stack("cobblestone") }])
})

it("discards a shulker-box item carrying the canonical empty tag", () => {
  const w = world(true)
  fuse(w)
  item(w, [1.25, origin[1], 0.5], stack("shulker_box", 1, EMPTY_SHULKER_TAG))
  w.entry(null)
  w.step()
  expect(w.entitiesInBox(all, ["item"])).toEqual([])
})

it.each([
  stack(
    "shulker_box",
    1,
    '{"BlockEntityTag":{"Items":[{"id":"minecraft:stick","Count":[1,"1"]}]}}',
  ),
  stack("bundle", 1, '{"Items":[{"id":"minecraft:stick","Count":[1,"1"]}]}'),
])("rejects a lethal hit on $id with contents", (contents) => {
  const w = world(true)
  fuse(w)
  item(w, [1.25, origin[1], 0.5], contents)
  w.entry(null)
  expect(() => w.step()).toThrowError(
    expect.objectContaining({
      code: "E_UNSUPPORTED_MECHANISM",
      details: expect.objectContaining({ item: contents.id }),
    }),
  )
})

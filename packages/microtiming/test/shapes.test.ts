import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import { buildTrace, buildTraceView, formatTraceText, type Pos } from "../src/wire"
import { NOTIFY_ALL, World } from "../src/world/world"
import { BOUNDS, blueprintOf, expectCode } from "./helpers"

function loadWorld(cells: [Pos, string][]) {
  const ruleset = createRuleset()
  return coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds: BOUNDS, placementOffset: [0, 0, 0] },
    decodeLitematic(blueprintOf(cells)),
  )
}

const BASE: Pos = [5, 65, 5]
const PAYLOAD: Pos = [6, 65, 5]
const SWITCH: Pos = [4, 65, 5]
const STONE = "minecraft:stone"
const PISTON: [Pos, string][] = [
  [BASE, "minecraft:piston[extended=false,facing=east]"],
  [SWITCH, "minecraft:lever[face=floor,facing=north,powered=false]"],
  [[4, 64, 5], STONE],
]
const FLIP = { id: "flip", type: "lever", at: SWITCH } as const
const STAIR = "minecraft:stone_stairs[facing=north,half=bottom,shape=straight,waterlogged=false]"
const leaf = (distance: number) =>
  `minecraft:oak_leaves[distance=${distance},persistent=false,waterlogged=false]`
const fence = (east: boolean) =>
  `minecraft:oak_fence[east=${east},north=false,south=false,waterlogged=false,west=false]`
const wall = (east: string, west: string, up: boolean) =>
  `minecraft:cobblestone_wall[east=${east},north=none,south=none,up=${up},waterlogged=false,west=${west}]`

it("forms an outer-left stair corner on piston landing and pulses the watching observer", () => {
  const target: Pos = [7, 65, 6]
  const watcher: Pos = [7, 65, 7]
  const observer = "minecraft:observer[facing=north,powered=false]"
  const world = loadWorld([
    ...PISTON,
    [PAYLOAD, "minecraft:oak_stairs[facing=west,half=bottom,shape=straight,waterlogged=false]"],
    [target, STAIR],
    [watcher, observer],
  ])
  const entryFrame = world.entry(FLIP)
  const extension = world.step()
  const motion = world.step()
  const landing = world.step()
  // The front stair faces west, counterclockwise from north; no matching south-side stair masks it.
  const corner = STAIR.replace("straight", "outer_left")
  expect(landing.core.delta).toContainEqual({ pos: target, state: corner })
  const sequence = landing.events.filter((event) => {
    const atTarget = event.targetPos?.join() === target.join()
    const atWatcher = event.targetPos?.join() === watcher.join()
    switch (event.kind) {
      case "pp.respond.end":
        return atTarget && event.callbackDirection === "north"
      case "world.write":
        return atTarget
      case "nc.call":
      case "pp.call":
        return event.updateCore?.join() === target.join()
      case "pp.respond.begin":
        return atWatcher && event.callbackDirection === "north"
      case "tileTick.enqueue":
        return atWatcher
      default:
        return false
    }
  })
  // Landing uses NOTIFY_ALL | MOVED. The queued PP clears NOTIFY_NEIGHBORS, so the
  // stair's replacement emits no NC and sends its own PP with MOVED | NOTIFY_LISTENERS.
  // All six PP calls are registered before the chained updater dispatches them.
  expect(sequence).toMatchObject([
    { kind: "pp.respond.end", mode: "queued", targetPos: target, returned: corner, flags: 66 },
    {
      kind: "world.write",
      targetPos: target,
      flags: 66,
      before: { state: STAIR },
      after: { state: corner },
    },
    ...["west", "east", "north", "south", "down", "up"].map((directionFromCore) => ({
      kind: "pp.call",
      updateCore: target,
      neighborState: corner,
      directionFromCore,
      flags: 66,
    })),
    {
      kind: "pp.respond.begin",
      targetPos: watcher,
      neighborState: corner,
      callbackDirection: "north",
    },
    {
      kind: "tileTick.enqueue",
      targetPos: watcher,
      item: { block: "minecraft:observer", priority: 0 },
      delay: 2,
    },
  ])
  const preceding = [extension, motion, landing]
  const trace = buildTrace(
    { entryFrame: entryFrame.core, frames: preceding.map((f) => f.core) },
    { entryFrame: entryFrame.events, frames: preceding.map((f) => f.events) },
  )
  const view = buildTraceView(trace.slice(3))
  for (const style of ["indent", "tree"] as const) {
    const rows = formatTraceText(view, { style, mode: "full" }).split("\n")
    const result = rows.findIndex((line) => line.includes(`返回 ${corner}`))
    const replacement = rows.findIndex((line) => line.includes("状态改变：shape=outer_left"))
    const group = rows.findIndex((line) => line.includes("发出 PP 更新：更新核 (7,65,6)"))
    expect(result).toBeGreaterThanOrEqual(0)
    expect(replacement).toBeGreaterThan(result)
    expect(group).toBeGreaterThan(replacement)
    const directionLine = /\* [西东北南下上] →/g
    expect(
      rows
        .slice(group + 1)
        .flatMap((line) => line.match(directionLine) ?? [])
        .slice(0, 6),
    ).toEqual(["* 西 →", "* 东 →", "* 北 →", "* 南 →", "* 下 →", "* 上 →"])
    expect(rows[group + 1]).toMatch(/\* 西 → \w+ \(6,65,6\)/)
  }
  const filtered = formatTraceText(view, {
    style: "indent",
    mode: "full",
    effectiveOnly: true,
  })
  expect(filtered).toContain("发出 PP 更新：更新核 (7,65,6)")
  expect(filtered).toContain("* 南 → Observer (7,65,7)")
  expect(filtered).not.toMatch(/\* 西 → \w+ \(6,65,6\)/)
  const compact = formatTraceText(buildTraceView(trace))
  expect(compact).toContain("活塞运动开始")
  expect(compact).not.toContain("[游戏刻 2]")
  expect(compact).toContain("活塞到位")
  expect(compact).toContain("状态改变：shape=outer_left")
  expect(compact).toContain("→ 改为 shape=outer_left")
  expect(world.step().core.delta).toEqual([])
  expect(world.step().core.delta).toContainEqual({
    pos: watcher,
    state: observer.replace("false", "true"),
  })
  world.step()
  expect(world.step().core.delta).toContainEqual({ pos: watcher, state: observer })
})

it("rejects a cold stair corner without its perpendicular neighbor", () => {
  const error = expectCode(
    () => loadWorld([[BASE, STAIR.replace("straight", "outer_left")]]),
    "E_INITIAL_STATE_INCOMPLETE",
  )
  expect(error.details.pos).toEqual(BASE)
})

it.each([
  [STONE, true],
  ["minecraft:glass", true],
  [leaf(7), false],
  ["minecraft:barrier", false],
  [
    "minecraft:nether_brick_fence[east=false,north=false,south=false,waterlogged=false,west=false]",
    false,
  ],
  ["minecraft:birch_fence[east=false,north=false,south=false,waterlogged=false,west=false]", true],
  ["minecraft:oak_fence_gate[facing=north,in_wall=false,open=false,powered=false]", true],
  ["minecraft:oak_fence_gate[facing=east,in_wall=false,open=false,powered=false]", false],
])("uses the vanilla fence connection for %s", (neighbor, connects) => {
  const world = loadWorld([[BASE, fence(false)]])
  world.entry(null)
  world.setBlockState(PAYLOAD, world.states.parse(neighbor), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(fence(connects))
})

it("admits waxed copper stairs but rejects random-ticking copper stairs", () => {
  const waxed = STAIR.replace("stone_stairs", "waxed_cut_copper_stairs")
  const world = loadWorld([[BASE, waxed]])
  expect(world.states.get(world.getState(BASE)).name).toBe(waxed)
  expectCode(() => loadWorld([[BASE, waxed.replace("waxed_", "")]]), "E_UNSUPPORTED_MECHANISM")
})

it("connects an iron bar to a wall and updates both ends", () => {
  const bars =
    "minecraft:iron_bars[east=false,north=false,south=false,waterlogged=false,west=false]"
  const world = loadWorld([[BASE, bars]])
  world.entry(null)
  world.setBlockState(PAYLOAD, world.states.parse(wall("none", "none", true)), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(bars.replace("east=false", "east=true"))
  expect(world.states.get(world.getState(PAYLOAD)).name).toBe(wall("none", "low", true))
})

it("uses the underside's full, partial, and center-only collision coverage for walls", () => {
  const west: Pos = [4, 65, 5]
  const above: Pos = [5, 66, 5]
  const world = loadWorld([
    [BASE, wall("low", "low", false)],
    [PAYLOAD, STONE],
    [west, STONE],
  ])
  world.entry(null)
  // Top east-facing stairs have a lower half only on the east; that covers neither full wall probe.
  world.setBlockState(
    above,
    world.states.parse(
      "minecraft:stone_stairs[facing=east,half=top,shape=straight,waterlogged=false]",
    ),
    NOTIFY_ALL,
  )
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("low", "low", false))
  // Redstone torches force a post via WALL_POST_OVERRIDE, despite having no collision shape.
  world.setBlockState(above, world.states.parse("minecraft:redstone_torch[lit=true]"), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("low", "low", true))
  world.setBlockState(above, world.states.parse("minecraft:air"), NOTIFY_ALL)
  // Two tall opposing arms suppress the post even under a full cube.
  world.setBlockState(above, world.states.parse(STONE), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("tall", "tall", false))
  // A north-facing gate covers the east/west arm probes, but not the north/south probes.
  world.setBlockState(
    above,
    world.states.parse(
      "minecraft:oak_fence_gate[facing=north,in_wall=false,open=false,powered=false]",
    ),
    NOTIFY_ALL,
  )
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("tall", "tall", false))
  world.setBlockState(
    above,
    world.states.parse(
      "minecraft:oak_fence_gate[facing=east,in_wall=false,open=false,powered=false]",
    ),
    NOTIFY_ALL,
  )
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("low", "low", true))
  // A vertical end rod covers the center post but not either arm.
  world.setBlockState(above, world.states.parse("minecraft:end_rod[facing=up]"), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("low", "low", true))
})

it("raises only the east wall arm under an east-connected pane", () => {
  const above: Pos = [5, 66, 5]
  const eastPane =
    "minecraft:glass_pane[east=true,north=false,south=false,waterlogged=false,west=false]"
  const world = loadWorld([
    [BASE, wall("low", "low", false)],
    [PAYLOAD, STONE],
    [SWITCH, STONE],
    [[6, 66, 5], STONE],
  ])
  world.entry(null)
  world.setBlockState(above, world.states.parse(eastPane), NOTIFY_ALL)
  // The pane covers the east probe and the post probe, but not the west probe.
  expect(world.states.get(world.getState(BASE)).name).toBe(wall("tall", "low", true))
})

it.each([
  [STONE, wall("tall", "tall", false), wall("tall", "tall", false)],
  [
    "minecraft:glass_pane[east=true,north=false,south=false,waterlogged=false,west=false]",
    wall("low", "low", false),
    wall("tall", "low", true),
  ],
])("uses the agreed wall probes for a moving %s payload", (payload, half, unshifted) => {
  const above: Pos = [5, 66, 5]
  const world = loadWorld([
    [BASE, wall("low", "low", false)],
    [PAYLOAD, STONE],
    [SWITCH, STONE],
  ])
  const moving = world.states.parse("minecraft:moving_piston[facing=up,type=normal]")
  world.place(above, moving)
  world.addPiston(above, {
    pushed: world.states.parse(payload),
    facing: "up",
    extending: true,
    source: false,
  })
  world.entry(null)
  world.step()
  // Trigger the wall's upper PP at half travel, then again when the payload has no offset.
  world.replaceWithStateForNeighborUpdate("up", moving, BASE, above, NOTIFY_ALL, 512)
  expect(world.states.get(world.getState(BASE)).name).toBe(half)
  world.step()
  world.replaceWithStateForNeighborUpdate("up", moving, BASE, above, NOTIFY_ALL, 512)
  expect(world.states.get(world.getState(BASE)).name).toBe(unshifted)
})

it("sets a fence gate's in_wall only for walls on its connection axis", () => {
  const gate = "minecraft:oak_fence_gate[facing=north,in_wall=false,open=false,powered=false]"
  const world = loadWorld([[BASE, gate]])
  world.entry(null)
  world.setBlockState([5, 65, 4], world.states.parse(wall("none", "none", true)), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(gate)
  world.setBlockState(PAYLOAD, world.states.parse(wall("none", "none", true)), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(
    gate.replace("in_wall=false", "in_wall=true"),
  )
})

it("updates leaf distance on the next tick after moving a log, then propagates across the next leaf", () => {
  const near: Pos = [6, 65, 6]
  const far: Pos = [6, 65, 7]
  const world = loadWorld([
    ...PISTON,
    [PAYLOAD, "minecraft:stripped_oak_wood[axis=y]"],
    [near, leaf(1)],
    [far, leaf(2)],
  ])
  world.entry(FLIP)
  expect(world.step().core.delta).not.toContainEqual({ pos: near, state: leaf(3) })
  const first = world.step()
  expect(first.core.delta).toContainEqual({ pos: near, state: leaf(3) })
  expect(first.events).toContainEqual(
    expect.objectContaining({ kind: "world.write", targetPos: near, flags: NOTIFY_ALL }),
  )
  expect(world.states.get(world.getState(far)).name).toBe(leaf(2))
  expect(world.step().core.delta).toContainEqual({ pos: far, state: leaf(4) })
  for (let i = 0; i < 10; i++) world.step()
  expect(world.states.get(world.getState(near)).name).toBe(leaf(7))
  expect(world.states.get(world.getState(far)).name).toBe(leaf(7))
})

it("skips a distance-1 leaf tick only for PP from a log", () => {
  const logName = "minecraft:oak_log[axis=y]"
  const world = loadWorld([
    [BASE, leaf(1)],
    [PAYLOAD, logName],
    [SWITCH, STONE],
  ])
  world.entry(null)
  world.replaceWithStateForNeighborUpdate(
    "east",
    world.states.parse(logName),
    BASE,
    PAYLOAD,
    NOTIFY_ALL,
    512,
  )
  const fromLog = world.entry(null)
  expect(fromLog.events.some((event) => event.kind === "tileTick.enqueue")).toBe(false)

  world.replaceWithStateForNeighborUpdate(
    "west",
    world.states.parse(STONE),
    BASE,
    SWITCH,
    NOTIFY_ALL,
    512,
  )
  expect(world.entry(null).events).toContainEqual(
    expect.objectContaining({
      kind: "tileTick.enqueue",
      targetPos: BASE,
      delay: 1,
      item: expect.objectContaining({ block: "minecraft:oak_leaves", priority: 0 }),
    }),
  )
  const tick = world.step()
  expect(tick.events).toContainEqual(
    expect.objectContaining({ kind: "tileTick.execute.begin", targetPos: BASE, state: leaf(1) }),
  )
  expect(tick.events.some((event) => event.kind === "world.write")).toBe(false)
  expect(world.states.get(world.getState(BASE)).name).toBe(leaf(1))
})

it("rejects a cold leaf distance that would change in its next scheduled tick", () => {
  const error = expectCode(() => loadWorld([[BASE, leaf(1)]]), "E_INITIAL_STATE_INCOMPLETE")
  expect(error.details.pos).toEqual(BASE)
})

it("offers a random decay tick only for unsupported nonpersistent leaves", () => {
  const persistent: Pos = [11, 65, 11]
  const world = loadWorld([
    [BASE, leaf(7)],
    [persistent, "minecraft:oak_leaves[distance=7,persistent=true,waterlogged=false]"],
    [[10, 65, 4], "minecraft:oak_log[axis=y]"],
    [[10, 66, 4], leaf(1)],
  ])
  expect(world.randomTickCandidates()).toEqual([{ pos: BASE, chance: 3 / 4096 }])
  const dropsOff = World.restore(
    { ...world.ctx, gamerules: { doTileDrops: false, randomTickSpeed: 3 } },
    world.record(),
  )
  expect(dropsOff.step([BASE]).core.writes).toEqual([{ pos: BASE, state: null }])
})

it("executes two random ticks in the order requested", () => {
  const second: Pos = [11, 65, 11]
  const cold = loadWorld([
    [BASE, leaf(7)],
    [second, leaf(7)],
  ])
  const world = World.restore(
    { ...cold.ctx, gamerules: { doTileDrops: false, randomTickSpeed: 3 } },
    cold.record(),
  )
  const { core, events } = world.step([second, BASE])
  expect(core.writes).toEqual([
    { pos: second, state: null },
    { pos: BASE, state: null },
  ])
  expect(
    events.filter((e) => e.kind.startsWith("randomTick.")).map((e) => [e.kind, e.targetPos]),
  ).toEqual([
    ["randomTick.begin", second],
    ["randomTick.end", second],
    ["randomTick.begin", BASE],
    ["randomTick.end", BASE],
  ])
})

it("keeps water on leaf decay", () => {
  const world = loadWorld([
    [BASE, "minecraft:oak_leaves[distance=7,persistent=false,waterlogged=true]"],
  ])
  const dropsOff = World.restore(
    { ...world.ctx, gamerules: { doTileDrops: false, randomTickSpeed: 3 } },
    world.record(),
  )
  expect(dropsOff.step([BASE]).core.writes).toEqual([
    { pos: BASE, state: "minecraft:water[level=0]" },
  ])
})

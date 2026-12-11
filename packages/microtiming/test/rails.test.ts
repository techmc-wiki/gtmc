import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos, TraceEvent } from "../src/wire"
import { offset, OPPOSITE, samePos } from "../src/world/geometry"
import { NOTIFY_ALL } from "../src/world/world"
import {
  blueprintOf,
  branchFor,
  childrenOf,
  compileWith,
  expectCode,
  runs,
  trackOf,
} from "./helpers"

const STONE = "minecraft:stone"
const REDSTONE_BLOCK = "minecraft:redstone_block"
const LEVER = "minecraft:lever[face=floor,facing=north,powered=false]"
const rail = (powered: boolean, shape = "east_west", kind = "powered_rail") =>
  `minecraft:${kind}[powered=${powered},shape=${shape},waterlogged=false]`
const normalRail = (shape = "north_south") => `minecraft:rail[shape=${shape},waterlogged=false]`

function flip(cells: [Pos, string][], at: Pos, doTileDrops = true) {
  const pub = compileWith(cells, {
    defaultRoot: "start",
    gamerules: { doTileDrops },
    actions: { flip: { type: "lever", at } },
    nodes: { start: { on: { flip: { to: "end" } } }, end: { stop: true } },
  })
  return trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
}

it("powers eight additional rails, not the ninth (PoweredRailBlock.java:23–26)", () => {
  const cells: [Pos, string][] = [
    [[2, 65, 5], LEVER],
    [[2, 64, 5], STONE],
  ]
  const positions = Array.from({ length: 10 }, (_, i): Pos => [3 + i, 65, 5])
  for (const pos of positions) {
    cells.push([pos, rail(false)], [[pos[0], 64, 5], STONE])
  }

  expect(flip(cells, [2, 65, 5]).core.entryFrame.delta.filter((cell) => cell.pos[0] > 2)).toEqual(
    positions.slice(0, 9).map((pos) => ({ pos, state: rail(true) })),
  )
})

it.each(["east", "west", "north", "south"] as const)(
  "propagates both ways along an ascending_%s rail (PoweredRailBlock.java:45–95)",
  (rise) => {
    const slope: Pos = [7, 65, 7]
    const raisedSupport = offset(slope, rise)
    const upperRail = offset(raisedSupport, "up")
    const shape = rise === "east" || rise === "west" ? "east_west" : "north_south"
    const track: [Pos, string][] = [
      [slope, rail(false, `ascending_${rise}`)],
      [offset(slope, "down"), STONE],
      [upperRail, rail(false, shape)],
      [raisedSupport, STONE],
    ]

    // When the upper rail is the source, the slope's search climbs. When the slope
    // is the source, the upper rail must search one block down to find it.
    for (const at of [offset(slope, OPPOSITE[rise]), offset(upperRail, rise)]) {
      const { core } = flip([...track, [at, LEVER], [offset(at, "down"), STONE]], at)
      expect(core.entryFrame.delta).toContainEqual({
        pos: slope,
        state: rail(true, `ascending_${rise}`),
      })
      expect(core.entryFrame.delta).toContainEqual({ pos: upperRail, state: rail(true, shape) })
    }
  },
)

it.each([
  ["powered_rail", "activator_rail"],
  ["activator_rail", "powered_rail"],
])("does not pass power from %s to %s", (kind, next) => {
  const at: Pos = [4, 65, 5]
  const { core } = flip(
    [
      [at, LEVER],
      [offset(at, "down"), STONE],
      [[5, 65, 5], rail(false, "east_west", kind)],
      [[5, 64, 5], STONE],
      [[6, 65, 5], rail(false, "east_west", kind)],
      [[6, 64, 5], STONE],
      [[7, 65, 5], rail(false, "east_west", next)],
      [[7, 64, 5], STONE],
    ],
    at,
  )

  expect(core.entryFrame.delta.filter((cell) => cell.pos[0] > 4)).toEqual([
    { pos: [5, 65, 5], state: rail(true, "east_west", kind) },
    { pos: [6, 65, 5], state: rail(true, "east_west", kind) },
  ])
})

it("does not follow a powered rail on a perpendicular axis (PoweredRailBlock.java:98–119)", () => {
  const at: Pos = [7, 65, 5]
  const { core } = flip(
    [
      [at, LEVER],
      [offset(at, "down"), STONE],
      [[6, 65, 5], rail(false, "north_south")],
      [[6, 64, 5], STONE],
      [[5, 65, 5], rail(false)],
      [[5, 64, 5], STONE],
    ],
    at,
  )
  expect(core.entryFrame.delta.filter((cell) => cell.pos[0] < 7)).toEqual([
    { pos: [6, 65, 5], state: rail(true, "north_south") },
  ])
})

function importRails(cells: [Pos, string][]) {
  const ruleset = createRuleset()
  return coldWorld(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [2, 63, 2], max: [13, 69, 13] },
      placementOffset: [0, 0, 0],
      gamerules: { doTileDrops: false, randomTickSpeed: 3 },
    },
    decodeLitematic(blueprintOf(cells)),
  )
}

function railUpdateSteps(events: TraceEvent[], response: TraceEvent): string[] {
  return runs(
    childrenOf(events, response).map((e) => {
      switch (e.kind) {
        case "world.write":
          return `W ${e.targetPos} ${e.flags}`
        case "nc.call":
          return `NC ${e.updateCore} ${e.callSite}`
        case "pp.call":
          return `PP ${e.updateCore}`
        default:
          return e.kind
      }
    }),
  )
}

it("deactivates the chain when its source breaks, with observers queued by PP after NC", () => {
  const source: Pos = [4, 65, 5]
  const slope: Pos = [5, 65, 5]
  const flat: Pos = [6, 66, 5]
  const end: Pos = [7, 66, 5]
  const observer = "minecraft:observer[facing=north,powered=false]"
  const world = importRails([
    [source, REDSTONE_BLOCK],
    [slope, rail(true, "ascending_east")],
    [flat, rail(true)],
    [end, rail(true)],
    [offset(slope, "down"), STONE],
    [offset(flat, "down"), STONE],
    [offset(end, "down"), STONE],
    [[5, 65, 6], observer],
    [[7, 66, 6], observer],
  ])

  world.breakBlock(source, false, 512)
  const { core, events } = world.entry(null)
  expect(core.delta).toEqual([
    { pos: source, state: null },
    { pos: slope, state: rail(false, "ascending_east") },
    { pos: flat, state: rail(false) },
    { pos: end, state: rail(false) },
  ])

  // AbstractRailBlock.java:121–133 (old state); World.java:265–278 (write);
  // PoweredRailBlock.java:129–134 (after the write, below before above).
  const slopeResponse = events.find(
    (e) => e.kind === "nc.respond.begin" && e.targetPos && samePos(e.targetPos, slope),
  )!
  expect(railUpdateSteps(events, slopeResponse)).toEqual([
    "W 5,65,5 3",
    "NC 5,66,5 state_replaced",
    "NC 5,65,5 state_replaced",
    "NC 5,64,5 state_replaced",
    "NC 5,65,5 set_block_state",
    "PP 5,65,5 ×6",
    "NC 5,64,5 rail_power_changed",
    "NC 5,66,5 rail_power_changed",
  ])
  const flatResponse = events.find(
    (e) => e.kind === "nc.respond.begin" && e.targetPos && samePos(e.targetPos, flat),
  )!
  expect(railUpdateSteps(events, flatResponse)).toEqual([
    "W 6,66,5 3",
    "NC 6,66,5 state_replaced",
    "NC 6,65,5 state_replaced",
    "NC 6,66,5 set_block_state",
    "PP 6,66,5 ×6",
    "NC 6,65,5 rail_power_changed",
  ])

  // The far end is reached by nested NC before the slope's own PP reaches its observer.
  // ObserverBlock.java:53–65 schedules from PP, with a two-tick delay.
  const observerTicks = events.flatMap((e) => {
    if (e.kind !== "tileTick.enqueue") return []
    const parent = events[e.parent![1]]!
    return [
      [
        e.item.pos,
        e.item.block,
        e.item.triggerTick,
        parent.kind,
        parent.kind === "pp.respond.begin" ? parent.neighborState : null,
      ],
    ]
  })
  expect(observerTicks).toEqual([
    [[7, 66, 6], "minecraft:observer", 2, "pp.respond.begin", rail(false)],
    [[5, 65, 6], "minecraft:observer", 2, "pp.respond.begin", rail(false, "ascending_east")],
  ])
  expect(world.step().core.delta).toEqual([])
  expect(world.step().core.delta).toEqual([
    { pos: [5, 65, 6], state: "minecraft:observer[facing=north,powered=true]" },
    { pos: [7, 66, 6], state: "minecraft:observer[facing=north,powered=true]" },
  ])
})

it("powers a pushed powered rail that lands beside a power source", () => {
  const at: Pos = [4, 65, 5]
  const from: Pos = [6, 65, 5]
  const to: Pos = [7, 65, 5]
  const { core } = flip(
    [
      [at, LEVER],
      [offset(at, "down"), STONE],
      [[5, 65, 5], "minecraft:piston[extended=false,facing=east]"],
      [from, rail(false)],
      [offset(from, "down"), STONE],
      [offset(to, "down"), STONE],
      [offset(to, "south"), REDSTONE_BLOCK],
    ],
    at,
  )
  const landed = [core.entryFrame, ...core.frames]
    .flatMap((frame) => frame.delta)
    .filter((cell) => samePos(cell.pos, to))
  expect(landed.at(-1)).toEqual({ pos: to, state: rail(true) })
})

it("reshapes a pushed activator rail and powers it from the line it joins", () => {
  const at: Pos = [4, 65, 5]
  const from: Pos = [6, 65, 5]
  const to: Pos = [7, 65, 5]
  const next = offset(to, "east")
  const { core } = flip(
    [
      [at, LEVER],
      [offset(at, "down"), STONE],
      [[5, 65, 5], "minecraft:sticky_piston[extended=false,facing=east]"],
      [from, rail(false, "north_south", "activator_rail")],
      [offset(from, "down"), STONE],
      [offset(to, "down"), STONE],
      [next, rail(true, "east_west", "activator_rail")],
      [offset(next, "down"), STONE],
      [offset(next, "east"), REDSTONE_BLOCK],
    ],
    at,
  )
  expect(core.frames.at(-1)!.delta).toContainEqual({
    pos: to,
    state: rail(true, "east_west", "activator_rail"),
  })
})

it("breaks when a sticky piston pulls away its support", () => {
  const at: Pos = [4, 64, 5]
  const support: Pos = [7, 64, 5]
  const onRail: Pos = [7, 65, 5]
  const track = flip(
    [
      [at, "minecraft:lever[face=floor,facing=north,powered=true]"],
      [offset(at, "down"), STONE],
      [[5, 64, 5], "minecraft:sticky_piston[extended=true,facing=east]"],
      [[6, 64, 5], "minecraft:piston_head[facing=east,short=false,type=sticky]"],
      [support, STONE],
      [onRail, rail(false)],
    ],
    at,
    false,
  )

  expect(track.core.frames[0]!.delta).toContainEqual({ pos: support, state: null })
  expect(track.core.frames[0]!.delta).toContainEqual({ pos: onRail, state: null })
  expect(track.core.frames.at(-1)!.delta).toContainEqual({ pos: [6, 64, 5], state: STONE })
})

it("loses its raised-end support without losing its base support (AbstractRailBlock.java:89–106)", () => {
  const slope: Pos = [5, 65, 5]
  const raisedSupport: Pos = [6, 65, 5]
  const world = importRails([
    [slope, rail(false, "ascending_east")],
    [offset(slope, "down"), STONE],
    [raisedSupport, "minecraft:stone_slab[type=top,waterlogged=false]"],
  ])
  world.breakBlock(raisedSupport, false, 512)
  expect(world.entry(null).core.delta).toEqual([
    { pos: slope, state: null },
    { pos: raisedSupport, state: null },
  ])
})

const coldRail: Pos = [5, 65, 5]
const below: Pos = [5, 64, 5]
const east: Pos = [6, 65, 5]

it("connects and powers a new activator rail between two east-west rails in the same frame", () => {
  const west = offset(coldRail, "west")
  const world = importRails([
    [offset(west, "west"), REDSTONE_BLOCK],
    [west, rail(true, "east_west", "activator_rail")],
    [offset(west, "down"), STONE],
    [below, STONE],
    [east, rail(false, "east_west", "activator_rail")],
    [offset(east, "down"), STONE],
  ])
  world.setBlockState(
    coldRail,
    world.states.parse(rail(false, "north_south", "activator_rail")),
    NOTIFY_ALL,
  )
  const finalState = rail(true, "east_west", "activator_rail")
  expect(world.entry(null).core.delta).toEqual([
    { pos: coldRail, state: finalState },
    { pos: east, state: finalState },
  ])
})

it.each<{ neighbors: [Pos, string][]; shape: string }>([
  {
    neighbors: [
      [east, normalRail()],
      [[5, 65, 6], normalRail()],
    ],
    shape: "south_east",
  },
  { neighbors: [[[5, 66, 4], normalRail()]], shape: "ascending_north" },
])("places a $shape rail to meet its neighbors", ({ neighbors, shape }) => {
  const world = importRails([
    [below, STONE],
    ...neighbors,
    ...neighbors.map(([pos]): [Pos, string] => [offset(pos, "down"), STONE]),
  ])
  world.setBlockState(coldRail, world.states.parse(normalRail()), NOTIFY_ALL)
  expect(world.getState(coldRail)).toBe(world.states.parse(normalRail(shape)))
})

it("reshapes the existing rail when a rail is placed east of it", () => {
  const world = importRails([
    [coldRail, normalRail()],
    [below, STONE],
    [offset(east, "down"), STONE],
  ])
  world.setBlockState(east, world.states.parse(normalRail()), NOTIFY_ALL)
  const expected = world.states.parse(normalRail("east_west"))
  expect(world.getState(east)).toBe(expected)
  expect(world.getState(coldRail)).toBe(expected)
})

it("switches a three-way rail junction on and off when a neighboring lever toggles", () => {
  const north = offset(coldRail, "north")
  const south = offset(coldRail, "south")
  const west = offset(coldRail, "west")
  const world = importRails([
    [below, STONE],
    [north, normalRail()],
    [offset(north, "down"), STONE],
    [south, normalRail()],
    [offset(south, "down"), STONE],
    [east, normalRail("east_west")],
    [offset(east, "down"), STONE],
    [west, LEVER],
    [offset(west, "down"), STONE],
  ])
  world.setBlockState(coldRail, world.states.parse(normalRail()), NOTIFY_ALL)
  expect(world.getState(coldRail)).toBe(world.states.parse(normalRail("south_east")))
  const off = world.states.parse(LEVER)
  world.setBlockState(west, world.states.with(off, "powered", "true"), NOTIFY_ALL)
  expect(world.getState(coldRail)).toBe(world.states.parse(normalRail("north_east")))
  world.setBlockState(west, off, NOTIFY_ALL)
  expect(world.getState(coldRail)).toBe(world.states.parse(normalRail("south_east")))
})

it.each<{ name: string; cells: [Pos, string][]; pos: Pos }>([
  { name: "missing base support", cells: [[coldRail, rail(false)]], pos: coldRail },
  {
    name: "missing raised-end top rim",
    cells: [
      [coldRail, rail(false, "ascending_east")],
      [below, STONE],
      [east, "minecraft:stone_slab[type=bottom,waterlogged=false]"],
    ],
    pos: coldRail,
  },
])("rejects a cold rail with $name", ({ cells, pos }) => {
  expect(expectCode(() => importRails(cells), "E_INITIAL_STATE_INCOMPLETE").details.pos).toEqual(
    pos,
  )
})

it.each<{ name: string; cells: [Pos, string][]; pos: Pos; powered: string }>([
  {
    name: "powered activator without power",
    cells: [
      [coldRail, rail(true, "east_west", "activator_rail")],
      [below, STONE],
    ],
    pos: coldRail,
    powered: "true",
  },
  {
    name: "inactive rail receiving direct power",
    cells: [
      [coldRail, rail(false)],
      [below, STONE],
      [east, REDSTONE_BLOCK],
    ],
    pos: coldRail,
    powered: "false",
  },
  {
    name: "inactive rail receiving power through a matching rail",
    cells: [
      [coldRail, rail(true)],
      [below, STONE],
      [[4, 65, 5], REDSTONE_BLOCK],
      [east, rail(false)],
      [[6, 64, 5], STONE],
    ],
    pos: east,
    powered: "false",
  },
])("preserves saved power on a cold $name", ({ cells, pos, powered }) => {
  const world = importRails(cells)
  expect(world.states.prop(world.getState(pos), "powered")).toBe(powered)
})

it.each(["powered_rail", "activator_rail"])("keeps water in a cold %s", (kind) => {
  const state = `minecraft:${kind}[powered=false,shape=east_west,waterlogged=true]`
  const world = importRails([
    [coldRail, state],
    [below, STONE],
  ])
  expect(world.fluidAt(coldRail)).toEqual([8, false])
  expect(world.step().core.writes).toEqual([])
})

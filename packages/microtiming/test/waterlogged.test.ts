import { expect, it } from "vite-plus/test"

import { AIR, createRuleset, StateTable } from "../src/rules"
import type { Pos, TraceEvent } from "../src/wire"
import { samePos } from "../src/world/geometry"
import { NOTIFY_LISTENERS, World } from "../src/world/world"

const HOST: Pos = [0, 1, 0]
const BELOW: Pos = [0, 0, 0]
const NORTH: Pos = [0, 1, -1]
const STONE = "minecraft:stone"
const STAIR = "minecraft:oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=true]"
const TRAPDOOR =
  "minecraft:oak_trapdoor[facing=north,half=bottom,open=false,powered=false,waterlogged=true]"

function world(state?: string): World {
  const ruleset = createRuleset()
  const w = new World({
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-2, -1, -2], max: [2, 3, 2] },
    placementOffset: [0, 0, 0],
  })
  w.place(BELOW, w.states.parse(STONE))
  if (state !== undefined) w.place(HOST, w.states.parse(state))
  return w
}

function updateFromBelow(w: World) {
  w.replaceWithStateForNeighborUpdate("down", w.getState(BELOW), HOST, BELOW, NOTIFY_LISTENERS, 512)
}

function enqueues(events: readonly TraceEvent[]) {
  return events.filter((e) => e.kind === "fluidTick.enqueue" || e.kind === "tileTick.enqueue")
}

function waterEnqueue(subTickOrder = 0) {
  return {
    kind: "fluidTick.enqueue",
    delay: 5,
    item: { pos: HOST, fluid: "minecraft:water", triggerTick: 5, subTickOrder },
  }
}

it.each([
  STAIR,
  "minecraft:oak_fence[east=false,north=false,south=false,waterlogged=true,west=false]",
  "minecraft:ender_chest[facing=north,waterlogged=true]",
  "minecraft:rail[shape=east_west,waterlogged=true]",
  TRAPDOOR,
])("enqueues still water on a PP to %s", (state) => {
  const w = world(state)
  updateFromBelow(w)
  expect(enqueues(w.entry(null).events)).toMatchObject([waterEnqueue()])
})

it.each([
  ["oak_leaves[distance=7,persistent=true,waterlogged=true]", "oak_leaves", 1],
  ["scaffolding[bottom=false,distance=0,waterlogged=true]", "scaffolding", 1],
  ["bubble_column[drag=false]", "bubble_column", 5],
] as const)("enqueues water before the block tick for %s", (state, block, delay) => {
  const w = world(`minecraft:${state}`)
  updateFromBelow(w)
  expect(enqueues(w.entry(null).events)).toMatchObject([
    waterEnqueue(),
    {
      kind: "tileTick.enqueue",
      delay,
      item: { pos: HOST, block: `minecraft:${block}`, triggerTick: delay, subTickOrder: 1 },
    },
  ])
})

it("enqueues the detector rail's placement recheck before a later PP enqueues water", () => {
  const w = world()
  w.placeEntity({
    kind: "minecart",
    pos: [0.5, 1.0625, 0.5],
    vel: [0, 0, 0],
    yaw: 0,
    yawFlipped: false,
    wobble: 0,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  })
  const rail = w.states.parse(
    "minecraft:detector_rail[powered=false,shape=east_west,waterlogged=true]",
  )
  w.setBlockState(HOST, rail, NOTIFY_LISTENERS)
  updateFromBelow(w)
  expect(enqueues(w.entry(null).events)).toMatchObject([
    {
      kind: "tileTick.enqueue",
      delay: 20,
      item: { pos: HOST, block: "minecraft:detector_rail", triggerTick: 20, subTickOrder: 0 },
    },
    waterEnqueue(1),
  ])
})

it("does not enqueue water for a dry stair", () => {
  const w = world(STAIR.replace("waterlogged=true", "waterlogged=false"))
  updateFromBelow(w)
  expect(enqueues(w.entry(null).events)).toEqual([])
})

it("breaks an unsupported ladder without a fluid tick from its PP callback", () => {
  const w = world("minecraft:ladder[facing=south,waterlogged=true]")
  w.place(NORTH, w.states.parse(STONE))
  w.setBlockState(NORTH, AIR, NOTIFY_LISTENERS)
  const { core, events } = w.entry(null)

  expect(core.delta).toContainEqual({ pos: HOST, state: "minecraft:water[level=0]" })
  const callback = events.find(
    (e) =>
      e.kind === "pp.respond.begin" &&
      e.state === "minecraft:ladder[facing=south,waterlogged=true]",
  )
  if (!callback) throw new Error("expected a ladder PP")
  expect(enqueues(events).filter((e) => e.parent?.[1] === callback.seq)).toEqual([])
})

function trapdoorEvents(events: readonly TraceEvent[]) {
  return events.filter(
    (e) =>
      (e.kind === "world.write" || e.kind === "fluidTick.enqueue") &&
      e.targetPos !== null &&
      samePos(e.targetPos, HOST),
  )
}

it("enqueues water after the trapdoor action changes the open face", () => {
  const w = world(TRAPDOOR)
  const { events } = w.entry({ id: "use", type: "trapdoor", at: HOST })
  expect(trapdoorEvents(events)).toMatchObject([
    { kind: "world.write", after: { state: TRAPDOOR.replace("open=false", "open=true") } },
    waterEnqueue(),
  ])
})

it.each([false, true])("enqueues water after a redstone write (already open: %s)", (open) => {
  const w = world(TRAPDOOR.replace("open=false", `open=${open}`))
  w.place([0, 0, -1], w.states.parse(STONE))
  w.place(NORTH, w.states.parse("minecraft:lever[face=floor,facing=north,powered=false]"))
  const { events } = w.entry({ id: "flip", type: "lever", at: NORTH })
  expect(trapdoorEvents(events)).toMatchObject([
    {
      kind: "world.write",
      after: { state: TRAPDOOR.replace("open=false,powered=false", "open=true,powered=true") },
    },
    waterEnqueue(),
  ])
})

import { expect, it } from "vite-plus/test"

import { createRuleset, StateTable } from "../src/rules"
import { buildTrace, buildTraceView, formatTraceText, type Pos } from "../src/wire"
import { World } from "../src/world/world"

const A: Pos = [0, 0, 0]
const B: Pos = [1, 0, 0]
const WATER = "minecraft:water"
const FLOWING_WATER = "minecraft:flowing_water"
const SOURCE = "minecraft:water[level=0]"

function createWorld() {
  const ruleset = createRuleset()
  return new World({
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [-1, -1, -1], max: [2, 2, 1] },
    placementOffset: A,
  })
}

it.each(["block", "fluid"])("shares sub-tick orders when scheduling %s first", (first) => {
  const world = createWorld()
  const stone = world.states.parse("minecraft:stone")
  world.place(A, stone)
  if (first === "fluid") world.scheduleFluidTick(B, WATER, 1)
  world.scheduleBlockTick(A, world.states.typeOf(stone), 1)
  if (first === "block") world.scheduleFluidTick(B, WATER, 1)
  const [firstKind, secondKind] =
    first === "block"
      ? ["tileTick.enqueue", "fluidTick.enqueue"]
      : ["fluidTick.enqueue", "tileTick.enqueue"]

  expect(world.entry(null).events).toMatchObject([
    { kind: firstKind, item: { subTickOrder: 0 } },
    { kind: secondKind, item: { subTickOrder: 1 } },
  ])
  expect(world.step().events).toMatchObject([
    { kind: "tileTick.dequeue", phase: "blockTicks.collect", tick: 1 },
    { kind: "tileTick.execute.begin", phase: "blockTicks.run", tick: 1 },
    { kind: "tileTick.execute.end", phase: "blockTicks.run", tick: 1 },
    { kind: "fluidTick.dequeue", phase: "fluidTicks.collect", tick: 1 },
    { kind: "fluidTick.skip", phase: "fluidTicks.run", tick: 1 },
  ])
})

it("deduplicates only the same position and exact fluid, then runs equal-due ticks in order", () => {
  const world = createWorld()
  world.scheduleFluidTick(A, FLOWING_WATER, 1)
  world.scheduleFluidTick(A, FLOWING_WATER, 2)
  world.scheduleFluidTick(A, WATER, 1)

  expect(world.entry(null).events).toMatchObject([
    { kind: "fluidTick.enqueue", item: { fluid: FLOWING_WATER, triggerTick: 1 } },
    { kind: "fluidTick.duplicate", item: { fluid: FLOWING_WATER }, fromEventId: [0, 0] },
    { kind: "fluidTick.enqueue", item: { fluid: WATER, triggerTick: 1 } },
  ])
  expect(world.step().events).toMatchObject([
    { kind: "fluidTick.dequeue", item: { fluid: FLOWING_WATER }, fromEventId: [0, 0] },
    { kind: "fluidTick.dequeue", item: { fluid: WATER }, fromEventId: [0, 2] },
    { kind: "fluidTick.skip", item: { fluid: FLOWING_WATER } },
    { kind: "fluidTick.skip", item: { fluid: WATER } },
  ])
  expect(world.step().events).toEqual([])
})

it("skips a flowing water tick at a source and exports that exact mismatch", () => {
  const world = createWorld()
  world.place(A, world.states.parse(SOURCE))
  world.scheduleFluidTick(A, FLOWING_WATER, 1)
  const entry = world.entry(null)
  const frame = world.step()
  expect(frame.events).toMatchObject([
    { kind: "fluidTick.dequeue" },
    {
      kind: "fluidTick.skip",
      phase: "fluidTicks.run",
      reason: "type_mismatch",
      state: SOURCE,
      item: { pos: A, fluid: FLOWING_WATER },
    },
  ])

  const trace = buildTrace(
    { entryFrame: entry.core, frames: [frame.core] },
    { entryFrame: entry.events, frames: [frame.events] },
  )
  const view = buildTraceView(trace, { baseTick: 40 })
  const full = formatTraceText(view, { mode: "full", lang: "en" })
  expect(full).toContain("fluid tick skipped: fluid type mismatch (flowing water)")
  const compact = formatTraceText(view, { effectiveOnly: true })
  expect(compact).toContain("添加流体计划刻事件（流动水，到期刻 41，+1）")
})

it("preserves waiting fluid ticks in a checkpoint and resumes the sub-tick counter", () => {
  const world = createWorld()
  expect(world.isQuiet()).toBe(true)
  world.scheduleFluidTick(B, WATER, 2)
  world.scheduleFluidTick(A, FLOWING_WATER, 2)
  world.entry(null)
  world.step()

  const record = world.record()
  expect(record.fluidTicks).toEqual([
    [B, WATER, 1, 0],
    [A, FLOWING_WATER, 1, 1],
  ])
  expect(record.nextSubTickOrder).toBe(2)
  expect(world.isQuiet()).toBe(false)

  const restored = World.restore(world.ctx, record)
  expect(restored.record()).toEqual(record)
  expect(restored.isQuiet()).toBe(false)
  restored.scheduleFluidTick(A, WATER, 1)
  expect(restored.entry(null).events).toMatchObject([
    { kind: "fluidTick.enqueue", item: { subTickOrder: 2 } },
  ])
  expect(restored.step().events.filter((e) => e.kind === "fluidTick.dequeue")).toMatchObject([
    { item: { pos: B, fluid: WATER }, fromEventId: { origin: "checkpoint" } },
    { item: { pos: A, fluid: FLOWING_WATER }, fromEventId: { origin: "checkpoint" } },
    { item: { pos: A, fluid: WATER }, fromEventId: [0, 0] },
  ])
  expect(restored.isQuiet()).toBe(true)
})

it("keeps a button release waiting while a fluid tick is pending", () => {
  const world = createWorld()
  const button: Pos = [0, 1, 0]
  world.place(A, world.states.parse("minecraft:stone"))
  world.place(
    button,
    world.states.parse("minecraft:stone_button[face=floor,facing=north,powered=false]"),
  )
  world.scheduleFluidTick(B, WATER, 30)
  world.entry({ id: "press", type: "button", at: button, cutUnpress: true })
  expect(world.record().blockTicks).toEqual([[button, "minecraft:stone_button", 20, 0, 0]])
})

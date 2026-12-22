import { expect, it } from "vite-plus/test"

import { sha256 } from "#sha256"

import { projectGraph } from "../src/artifacts/project"
import { publish } from "../src/artifacts/publish"
import { buildGraph } from "../src/graph/build"
import { loadGraph } from "../src/graph/load"
import { decodeLitematic } from "../src/import/litematic"
import { parseGraphSidecar } from "../src/import/sidecar"
import { objectPath } from "../src/index"
import { createRuleset, Ruleset, StateTable } from "../src/rules"
import {
  buildQueueTimeline,
  buildSteps,
  buildTrace,
  buildTraceView,
  canonicalBytes,
  type Branch,
  type Pos,
  type QueueSeed,
  type QueueTimeline,
} from "../src/wire"
import { type ActionInput, FORCE_STATE, World } from "../src/world/world"
import { blueprintOf, branchFor, compileWith, type GraphPublication, runsOf } from "./helpers"
import { json } from "./litematic"

const observer = "minecraft:observer[facing=down,powered=false]"

function replay(pub: GraphPublication, branch: Branch, seed: QueueSeed) {
  if (!("track" in branch)) throw new Error("expected a single track")
  const { track } = branch
  const { steps, view } = runsOf(pub, branch).lower
  return {
    steps,
    timeline: buildQueueTimeline(seed, steps, view),
    durationGt: track.durationGt,
  }
}

function expectWaitingQueues(
  timeline: QueueTimeline,
  index: number,
  duration: number,
  end: QueueSeed,
) {
  const { ticks, blockEvents } = timeline.at(index)
  expect(
    ticks
      .filter((item) => item.status === "waiting")
      .map(({ pos, block, dueTick, priority }, rank) => [
        pos,
        block,
        dueTick - duration,
        priority,
        rank,
      ]),
  ).toEqual(end.blockTicks)
  expect(
    blockEvents
      .filter((item) => item.status === "waiting")
      .map(({ pos, block, eventType, data }) => [pos, block, eventType, data]),
  ).toEqual(end.blockEvents)
}

it("replays the RS latch set branch to the target checkpoint in sim coordinates", () => {
  const blueprintBytes = blueprintOf(
    [
      [[0, 0, 1], "minecraft:note_block[instrument=harp,note=2,powered=false]"],
      [[0, 0, 2], "minecraft:red_concrete"],
      [[0, 1, 1], observer],
      [[0, 2, 1], "minecraft:note_block[instrument=basedrum,note=3,powered=false]"],
      [[0, 2, 2], "minecraft:lime_concrete"],
      [[0, 3, 1], observer],
      [[0, 4, 1], observer],
      [[0, 5, 0], "minecraft:dropper[facing=up,triggered=false]"],
      [[0, 5, 1], observer],
      [[0, 5, 2], "minecraft:white_stained_glass"],
      [[0, 6, 0], "minecraft:dropper[facing=down,triggered=false]"],
      [[0, 6, 1], "minecraft:white_concrete"],
      [[0, 6, 2], "minecraft:comparator[facing=north,mode=compare,powered=false]"],
    ],
    [
      [
        [0, 5, 0],
        {
          id: "minecraft:dropper",
          Items: [{ Slot: 0, id: "minecraft:white_stained_glass", Count: 1 }],
        },
      ],
      [[0, 6, 0], { id: "minecraft:dropper", Items: [] }],
      [[0, 6, 2], { id: "minecraft:comparator", OutputSignal: 0 }],
    ],
  )
  const sidecar = parseGraphSidecar(
    json({
      bounds: { min: [-3, -3, -3], max: [3, 9, 5] },
      placementOffset: [20, 60, -40],
      defaultRoot: "cold",
      actions: { set: { type: "note_block", at: [0, 2, 1] } },
      nodes: { cold: { on: { set: { to: "set" } } }, set: { stop: true } },
    }),
  )
  const { graph, blueprint } = loadGraph(blueprintBytes, sidecar)
  const pub = publish(projectGraph(graph, { sidecar, blueprint }), blueprintBytes)
  const cold = graph.nodes.get(graph.defaultRootId)!
  const branch = branchFor(pub, cold.id, "set")
  const { timeline, steps, durationGt } = replay(pub, branch, cold.record)
  const enqueue = steps.findIndex((step) => step.kind === "tileTick.enqueue")
  expect(timeline.at(enqueue).ticks).toMatchObject([
    { pos: [20, 63, -39], block: "minecraft:observer", dueTick: 2, status: "waiting" },
  ])
  expectWaitingQueues(
    timeline,
    steps.length - 1,
    durationGt,
    graph.nodes.get(branch.targetNodeId)!.record,
  )
})

function snapshotOf(pub: GraphPublication, id: string) {
  const { object } = pub.manifest.nodes[id].snapshot
  const bytes = pub.objects.get(objectPath({ kind: "snapshot", sha256: object.sha256 }))!.bytes
  return { bytes, object }
}

it("replays a full observer-clock lap to the waiting ticks in its checkpoint", () => {
  const east: Pos = [0, 1, 0]
  const west: Pos = [1, 1, 0]
  const click: Pos = [0, 0, 2]
  const cells: [Pos, string][] = [
    [east, "minecraft:observer[facing=east,powered=false]"],
    [west, "minecraft:observer[facing=west,powered=false]"],
    [click, "minecraft:note_block[instrument=harp,note=0,powered=false]"],
  ]
  const blueprintBytes = blueprintOf(cells)
  const blueprint = decodeLitematic(blueprintBytes)
  const sidecar = parseGraphSidecar(
    json({
      bounds: { min: [-2, -1, -2], max: [3, 4, 4] },
      defaultRoot: "cold",
      actions: { click: { type: "note_block", at: click } },
      explore: {},
    }),
  )
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const world = new World({ ruleset, states, bounds: sidecar.bounds, placementOffset: [0, 0, 0] })
  for (const [pos, state] of cells) world.place(pos, states.parse(state))
  world.scheduleBlockTick(east, ruleset.type("minecraft:observer")!, 1)
  const graph = buildGraph(world.ctx, sidecar, world)
  const pub = publish(projectGraph(graph, { sidecar, blueprint }), blueprintBytes)
  const lap = branchFor(pub, graph.defaultRootId, "click")
  expect(lap.targetNodeId).toBe(lap.sourceNodeId)
  const node = graph.nodes.get(lap.sourceNodeId)!
  const { timeline, steps, durationGt } = replay(pub, lap, node.record)
  expect(durationGt).toBeGreaterThan(0)
  expect(node.record.blockTicks[0]).toBeDefined()
  expect(timeline.at(-1).ticks).toEqual(
    node.record.blockTicks.map(([pos, block, dueTick, priority], i) => ({
      pos,
      block,
      dueTick,
      priority,
      order: i + 1,
      enqueuedAt: null,
      addedTick: null,
      addedBy: null,
      adds: [],
      runTick: 1,
      executedAt: null,
      status: "waiting",
    })),
  )
  expectWaitingQueues(timeline, steps.length - 1, durationGt, node.record)
  expect(JSON.parse(new TextDecoder().decode(snapshotOf(pub, node.id).bytes))).toEqual({
    cells: node.cells,
    blockTicks: node.record.blockTicks,
  })
})

it("keeps a quiet snapshot's old hash and publishes the FIFO queue in an entry checkpoint", () => {
  const pos: Pos = [5, 65, 5]
  const block = "minecraft:note_block"
  const pub = compileWith([[pos, `${block}[instrument=harp,note=0,powered=false]`]], {
    defaultRoot: "cold",
    actions: { tune: { type: "note_block", at: pos } },
    nodes: { cold: { on: { tune: { ticks: 0, to: "queued" } } }, queued: { stop: true } },
  })
  const root = pub.manifest.defaultRootNodeId
  const quiet = snapshotOf(pub, root)
  const quietBytes = canonicalBytes({ cells: pub.snapshots.get(root)!.cells })
  expect(quiet.bytes).toEqual(quietBytes)
  expect(quiet.object.sha256).toBe(sha256(quietBytes))
  const branch = branchFor(pub, root, "tune")
  const { steps, timeline } = replay(pub, branch, { blockTicks: [], blockEvents: [] })
  const enqueue = steps.findIndex((step) => step.kind === "blockEvent.enqueue")
  expect(timeline.at(enqueue).blockEvents).toMatchObject([
    { addedTick: 0, addedBy: null, runTick: 1, status: "waiting" },
  ])
  expect(JSON.parse(new TextDecoder().decode(snapshotOf(pub, branch.targetNodeId).bytes))).toEqual({
    cells: pub.snapshots.get(branch.targetNodeId)!.cells,
    blockEvents: [[pos, block, 0, 0]],
  })
})

function runWorld(world: World, action: ActionInput | null, ticks: number) {
  const seed = world.record()
  const entry = world.entry(action)
  const frames = Array.from({ length: ticks }, () => world.step())
  const trace = buildTrace(
    { entryFrame: entry.core, frames: frames.map((frame) => frame.core) },
    { entryFrame: entry.events, frames: frames.map((frame) => frame.events) },
  )
  const steps = buildSteps(trace)
  return { steps, timeline: buildQueueTimeline(seed, steps, buildTraceView(trace)) }
}

it("pops equal-due ticks by priority, skips a replaced block, and drops finished items next tick", () => {
  const start: Pos = [0, 0, 0]
  const target: Pos = [1, 0, 0]
  const stone = "minecraft:stone"
  const granite = "minecraft:granite"
  const ruleset = new Ruleset([
    {
      id: stone,
      action: "lever",
      behavior: {
        onUse(w, pos, state) {
          w.scheduleBlockTick(target, w.states.typeOf(w.getState(target)), 1, 0)
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1, -2)
          return "CONSUME"
        },
        scheduledTick(w, pos, state) {
          const previous = w.getState(target)
          if (w.states.typeOf(previous).id !== granite) return
          w.scheduleBlockTick(target, w.states.typeOf(previous), 0)
          w.scheduleBlockTick(target, w.states.typeOf(previous), 3)
          w.scheduleBlockTick(pos, w.states.typeOf(state), 0, -2)
          w.addBlockEvent(pos, w.states.typeOf(state), 2, 0)
          w.setBlockState(target, state, FORCE_STATE)
        },
      },
    },
    { id: granite },
  ])
  const states = new StateTable(ruleset)
  const world = new World({
    ruleset,
    states,
    bounds: { min: start, max: target },
    placementOffset: start,
  })
  world.place(start, states.parse(stone))
  world.place(target, states.parse(granite))
  const { steps, timeline } = runWorld(world, { id: "go", type: "lever", at: start }, 2)
  const firstPop = steps.findIndex((step) => step.kind === "tileTick.dequeue")
  expect(timeline.at(firstPop).ticks).toMatchObject([
    {
      block: stone,
      order: 2,
      dueTick: 1,
      priority: -2,
      status: "collected",
      addedBy: null,
      addedTick: 0,
      runTick: 1,
      executedAt: null,
    },
    {
      block: granite,
      order: 1,
      dueTick: 1,
      priority: 0,
      status: "waiting",
      addedBy: null,
      addedTick: 0,
      runTick: 1,
      executedAt: null,
    },
  ])
  const begin = steps.findIndex((step) => step.kind === "tileTick.execute.begin")
  const running = timeline.at(begin)
  const enqueue = steps.findIndex((step) => step.kind === "tileTick.enqueue" && step.tick === 1)
  const afterEnqueue = timeline.at(enqueue)
  expect(afterEnqueue.ticks).toMatchObject([
    {
      block: stone,
      order: 2,
      status: "running",
      adds: [{ queue: "tick", order: 3, result: "added", step: enqueue }],
    },
    { block: granite, order: 1, status: "collected" },
    {
      block: granite,
      order: 3,
      status: "waiting",
      dueTick: 1,
      addedBy: { queue: "tick", order: 2 },
      addedTick: 1,
      runTick: 2,
      adds: [],
    },
  ])
  const dupe = steps.findIndex((step) => step.kind === "tileTick.duplicate" && step.tick === 1)
  expect(timeline.at(dupe).duplicate).toEqual({ queue: "tick", order: 3 })
  expect(timeline.at(dupe).ticks[0]).toMatchObject({
    order: 2,
    adds: [
      { queue: "tick", order: 3, result: "added", step: enqueue },
      { queue: "tick", order: 3, result: "duplicate", step: dupe },
    ],
  })
  const eventEnqueue = steps.findIndex((step) => step.kind === "blockEvent.enqueue")
  expect(timeline.at(eventEnqueue).blockEvents).toMatchObject([
    { order: 1, addedBy: { queue: "tick", order: 2 }, addedTick: 1, runTick: 1, status: "waiting" },
  ])
  const reschedule = steps.findIndex(
    (step) => step.kind === "tileTick.enqueue" && step.tick === 1 && step.block === stone,
  )
  const skip = steps.findIndex((step) => step.kind === "tileTick.skip")
  const skipped = timeline.at(skip)
  expect(skipped.duplicate).toBeNull()
  expect(skipped.ticks).toMatchObject([
    {
      block: stone,
      order: 2,
      status: "done",
      adds: [
        { queue: "tick", order: 3, result: "added", step: enqueue },
        { queue: "tick", order: 3, result: "duplicate", step: dupe },
        { queue: "tick", order: 4, result: "added", step: reschedule },
        { queue: "blockEvent", order: 1, result: "added", step: eventEnqueue },
      ],
    },
    { block: stone, order: 4, status: "waiting", runTick: 2 },
    { block: granite, order: 1, status: "skipped", executedAt: skip },
    { block: granite, order: 3, status: "waiting" },
  ])
  const nextTick = steps.findIndex((step) => step.tick === 2)
  expect(timeline.at(nextTick).ticks).toMatchObject([
    { block: stone, order: 4, status: "collected", dueTick: 1, runTick: 2 },
    { block: granite, order: 3, status: "waiting", dueTick: 1, runTick: 2 },
  ])
  expect(running.ticks[0]).toMatchObject({ status: "running", runTick: 1, adds: [] })
  expect(afterEnqueue.ticks[0]).toMatchObject({
    status: "running",
    adds: [{ queue: "tick", order: 3, result: "added", step: enqueue }],
  })
  expect(timeline.at(skip)).toEqual(skipped)
  expect(timeline.at(skip).ticks).not.toBe(skipped.ticks)
  expect(timeline.at(skip).blockEvents).not.toBe(skipped.blockEvents)
})

it("drains block events appended during execution in FIFO order in the same tick", () => {
  const pos: Pos = [0, 0, 0]
  const block = "minecraft:stone"
  const replaced = "minecraft:granite"
  const ruleset = new Ruleset([
    {
      id: block,
      behavior: {
        onSyncedBlockEvent(w, at, state, eventType, data) {
          if (data === 2) return "no_handler"
          const type = w.states.typeOf(state)
          w.addBlockEvent(at, type, eventType, 2)
          w.addBlockEvent(at, type, eventType, 2)
          return true
        },
      },
    },
    { id: replaced },
  ])
  const states = new StateTable(ruleset)
  const world = World.restore(
    { ruleset, states, bounds: { min: pos, max: pos }, placementOffset: pos },
    {
      bounds: { min: pos, max: pos },
      placementOffset: pos,
      gameTime: 0,
      cells: [[pos, block, null]],
      blockTicks: [],
      fluidTicks: [],
      nextSubTickOrder: 0,
      blockEvents: [
        [pos, block, 3, 1],
        [pos, replaced, 3, 2],
      ],
      tickerActive: [],
      tickerPending: [],
      burnout: [],
    },
  )
  const { steps, timeline } = runWorld(world, null, 1)
  const dequeue = steps.findIndex((step) => step.kind === "blockEvent.dequeue")
  expect(timeline.at(dequeue).blockEvents).toMatchObject([
    {
      block,
      eventType: 3,
      data: 1,
      order: 1,
      enqueuedAt: null,
      addedBy: null,
      addedTick: null,
      runTick: 1,
      executedAt: null,
      status: "waiting",
    },
    { block: replaced, eventType: 3, data: 2, order: 2, enqueuedAt: null, status: "waiting" },
  ])
  const enqueue = steps.findIndex((step) => step.kind === "blockEvent.enqueue")
  const dupe = steps.findIndex((step) => step.kind === "blockEvent.duplicate")
  expect(timeline.at(dupe).duplicate).toEqual({ queue: "blockEvent", order: 3 })
  expect(timeline.at(dupe).blockEvents).toMatchObject([
    {
      data: 1,
      status: "running",
      adds: [
        { queue: "blockEvent", order: 3, result: "added", step: enqueue },
        { queue: "blockEvent", order: 3, result: "duplicate", step: dupe },
      ],
    },
    { block: replaced, data: 2, status: "waiting" },
    {
      block,
      data: 2,
      status: "waiting",
      enqueuedAt: enqueue,
      addedBy: { queue: "blockEvent", order: 1 },
      addedTick: 1,
      runTick: 1,
    },
  ])
  const firstEnd = steps.findIndex((step) => step.kind === "blockEvent.execute.end")
  expect(timeline.at(firstEnd).blockEvents).toMatchObject([
    { data: 1, status: "done" },
    { block: replaced, data: 2, status: "waiting" },
    { block, data: 2, status: "waiting" },
  ])
  const skip = steps.findIndex((step) => step.kind === "blockEvent.skip")
  const secondBegin = steps.findLastIndex((step) => step.kind === "blockEvent.execute.begin")
  expect(steps[secondBegin].tick).toBe(steps[dupe].tick)
  expect(timeline.at(secondBegin).blockEvents).toMatchObject([
    { data: 1, status: "done" },
    { block: replaced, data: 2, status: "skipped", executedAt: skip },
    { block, data: 2, status: "running", executedAt: secondBegin },
  ])
  expect(timeline.at(steps.length - 1)).toMatchObject({
    duplicate: null,
    blockEvents: [
      { data: 1, status: "done" },
      { block: replaced, data: 2, status: "skipped" },
      { block, data: 2, status: "failed" },
    ],
  })
})

it("shows the discarded button release as a cut scheduled tick", () => {
  const at: Pos = [5, 65, 5]
  const pub = compileWith(
    [
      [at, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
      [[5, 64, 5], "minecraft:stone"],
    ],
    {
      defaultRoot: "cold",
      actions: { press: { type: "button", at, cutUnpress: true } },
      explore: {},
    },
  )
  const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
  const { steps, timeline } = replay(pub, branch, { blockTicks: [], blockEvents: [] })
  const enqueue = steps.findIndex((step) => step.kind === "tileTick.enqueue")
  const cut = steps.findIndex((step) => step.kind === "tileTick.cut")
  expect(timeline.at(enqueue).ticks).toMatchObject([{ status: "waiting", executedAt: null }])
  expect(timeline.at(cut).ticks).toEqual([
    {
      pos: at,
      block: "minecraft:stone_button",
      order: 1,
      dueTick: 20,
      priority: 0,
      status: "cut",
      enqueuedAt: enqueue,
      addedTick: 0,
      addedBy: null,
      adds: [],
      runTick: 20,
      executedAt: cut,
    },
  ])
})

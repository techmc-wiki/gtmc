import { describe, expect, it } from "vite-plus/test"

import { createRuleset, StateTable } from "../src/rules"
import type { Pos, TraceEvent } from "../src/wire"
import { FORCE_STATE, NOTIFY_ALL, type SimContext, World } from "../src/world/world"
import {
  branchFor,
  childrenOf,
  compileWith,
  expectCode,
  type GraphPublication,
  runs,
  steps,
  trackOf,
} from "./helpers"

const BASE: Pos = [5, 65, 5]
const FRONT: Pos = [6, 65, 5]
const FAR: Pos = [7, 65, 5]
const SWITCH: Pos = [4, 65, 5]
const SUPPORT: Pos = [4, 64, 5]
const STONE = "minecraft:stone"
const LEVER = "minecraft:lever[face=floor,facing=north,powered=false]"
const PISTON = "minecraft:piston[extended=false,facing=east]"
const EXTENDED = "minecraft:piston[extended=true,facing=east]"
const STICKY = "minecraft:sticky_piston[extended=false,facing=east]"
const HEAD = "minecraft:piston_head[facing=east,short=false,type=normal]"
const STICKY_HEAD = "minecraft:piston_head[facing=east,short=false,type=sticky]"
const MOVING = "minecraft:moving_piston[facing=east,type=normal]"
const MOVING_STICKY = "minecraft:moving_piston[facing=east,type=sticky]"
const OBSERVER = "minecraft:observer"
const POWERED_OBSERVER = `${OBSERVER}[facing=west,powered=true]`
const LIT_TORCH = "minecraft:redstone_torch[lit=true]"

function placedWorld(cells: [Pos, string][]) {
  const ruleset = createRuleset()
  const ctx: SimContext = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [2, 63, 2], max: [13, 69, 13] },
    placementOffset: [0, 0, 0],
  }
  const world = new World(ctx)
  for (const [pos, state] of cells) world.place(pos, ctx.states.parse(state))
  return world
}

const action = { type: "lever", at: SWITCH } as const
const fixtures = (base: string, cells: [Pos, string][] = []): [Pos, string][] => [
  [BASE, base],
  [SWITCH, LEVER],
  [SUPPORT, STONE],
  ...cells,
]
const toggle = (out: object, on: object, otherNodes: object = {}) => ({
  defaultRoot: "off",
  actions: { flip: action },
  nodes: { off: { on: { flip: { to: "on", ...out } } }, on, ...otherNodes },
})

function blockEvent(frame: TraceEvent[], eventType: number) {
  const event = frame.find(
    (e) => e.kind === "blockEvent.execute.begin" && e.key.eventType === eventType,
  )
  if (!event) throw new Error(`missing block event ${eventType}`)
  return event
}

const pistonRender = (pushedState: string, extending: boolean, source: boolean) => ({
  kind: "moving_piston",
  pushedState,
  facing: "east",
  extending,
  source,
})
const landingRender = (pushedState: string, extending: boolean, source: boolean) => ({
  ...pistonRender(pushedState, extending, source),
  progress: 0,
  lastProgress: 0,
})

function motionLabels(frame: TraceEvent[]) {
  return frame.flatMap((e) =>
    e.kind === "ticker.execute.end"
      ? [[e.targetPos, e.motion && [e.motion.progress, e.motion.lastProgress]]]
      : [],
  )
}

function snapshot(pub: GraphPublication, nodeId: string) {
  return pub.snapshots.get(nodeId)!.cells
}

describe("vanilla piston movement", () => {
  const pub = compileWith(fixtures(PISTON, [[FRONT, STONE]]), {
    defaultRoot: "off",
    actions: { flip: action },
    nodes: {
      off: { on: { flip: { to: "on" } } },
      on: { on: { flip: { to: "retracted" } } },
      retracted: { stop: true },
    },
  })
  const on = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
  const off = branchFor(pub, on.targetNodeId, "flip")
  const extend = trackOf(pub, on)
  const retract = trackOf(pub, off)

  it("ticks extension on the block-event tick and lands two ticks later", () => {
    const { core, events } = extend
    expect(blockEvent(events.frames[0]!, 0)).toMatchObject({
      phase: "blockEvents",
      key: { pos: BASE, data: 5 },
    })
    expect(extend.durationGt).toBe(3)
    expect(core.frames[0]!.delta).toEqual([
      { pos: BASE, state: EXTENDED },
      {
        pos: FRONT,
        state: MOVING,
        renderData: { ...pistonRender(HEAD, true, true), progress: 0.5, lastProgress: 0 },
      },
      {
        pos: FAR,
        state: MOVING,
        renderData: { ...pistonRender(STONE, true, false), progress: 0.5, lastProgress: 0 },
      },
    ])
    expect(core.frames[0]!.writes).toEqual([
      { pos: FAR, state: MOVING, renderData: landingRender(STONE, true, false) },
      { pos: FRONT, state: MOVING, renderData: landingRender(HEAD, true, true) },
      { pos: BASE, state: EXTENDED },
    ])
    expect(motionLabels(events.frames[0]!)).toEqual([
      [FAR, [0.5, 0]],
      [FRONT, [0.5, 0]],
    ])
    expect(motionLabels(events.frames[1]!)).toEqual([
      [FAR, [1, 0.5]],
      [FRONT, [1, 0.5]],
    ])
    expect(core.frames[1]!.delta).toEqual([
      {
        pos: FRONT,
        state: MOVING,
        renderData: { ...pistonRender(HEAD, true, true), progress: 1, lastProgress: 0.5 },
      },
      {
        pos: FAR,
        state: MOVING,
        renderData: { ...pistonRender(STONE, true, false), progress: 1, lastProgress: 0.5 },
      },
    ])
    expect(core.frames[2]!.delta).toEqual([
      { pos: FRONT, state: HEAD },
      { pos: FAR, state: STONE },
    ])
    expect(motionLabels(events.frames[2]!)).toEqual([
      [FAR, null],
      [FRONT, null],
    ])
  })

  it("orders extension writes, shape updates, and neighbor callbacks before the ticker phase", () => {
    const frame = extend.events.frames[0]!
    const callback = blockEvent(frame, 0)
    expect(runs(steps(frame, callback))).toEqual([
      "W 7,65,5 68",
      "PP 7,65,5 ×6",
      "ticker.register",
      "W 6,65,5 68",
      "PP 6,65,5 ×6",
      "ticker.register",
      "NC 6,65,5 ×2",
      "W 5,65,5 67",
      "NC 5,65,5",
      "PP 5,65,5 ×6",
    ])
    const calls = childrenOf(frame, callback)
    expect(
      calls.flatMap((e) => (e.kind === "nc.call" ? [[e.updateCore, e.sourceBlock]] : [])),
    ).toEqual([
      [FRONT, STONE],
      [FRONT, "minecraft:piston_head"],
      [BASE, "minecraft:piston"],
    ])
    expect(
      calls.flatMap((e) =>
        e.kind === "pp.call" && e.updateCore?.[0] === 7 ? [e.callbackDirection] : [],
      ),
    ).toEqual(["east", "west", "south", "north", "up", "down"])
    const register = frame.find((e) => e.kind === "ticker.register")!
    const ticker = frame.find((e) => e.kind === "ticker.execute.begin")!
    expect(ticker).toMatchObject({
      phase: "blockEntities",
      fromEventId: [1, register.seq],
      targetPos: FAR,
      parent: null,
    })

    const landing = extend.events.frames[2]!
    const landTicker = landing.find((e) => e.kind === "ticker.execute.begin")!
    const direct = childrenOf(landing, landTicker).filter(
      (e) => e.kind === "pp.call" && e.mode === "direct",
    )
    expect(direct.map((e) => e.kind === "pp.call" && e.callbackDirection)).toEqual([
      "west",
      "east",
      "north",
      "south",
      "down",
      "up",
    ])
    for (const call of direct) {
      expect(call).toMatchObject({
        targetPos: FAR,
        updateCore: null,
        directionFromCore: null,
        flags: null,
        updateDepth: null,
      })
      expect(childrenOf(landing, call).map((e) => e.kind)).toEqual([
        "pp.respond.begin",
        "pp.respond.end",
      ])
    }
  })

  it("retracts a normal piston without pulling the pushed block", () => {
    expect(retract.durationGt).toBe(3)
    const first = retract.events.frames[0]!
    const callback = blockEvent(first, 1)
    expect(runs(steps(first, callback))).toEqual([
      "W 5,65,5 20",
      "ticker.register",
      "NC 5,65,5",
      "PP 5,65,5 ×6",
      "W 6,65,5 3",
      "NC 6,65,5",
      "PP 6,65,5 ×6",
    ])
    expect(retract.core.frames[0]!.delta).toEqual([
      {
        pos: BASE,
        state: MOVING,
        renderData: { ...pistonRender(PISTON, false, true), progress: 0.5, lastProgress: 0 },
      },
      { pos: FRONT, state: null },
    ])
    expect(retract.core.frames[0]!.writes).toEqual([
      { pos: BASE, state: MOVING, renderData: landingRender(PISTON, false, true) },
      { pos: FRONT, state: null },
    ])
    expect(retract.core.frames[2]!.delta).toEqual([{ pos: BASE, state: PISTON }])
    expect(snapshot(pub, off.targetNodeId)).toContainEqual({ pos: FAR, state: STONE })
  })

  it("pulls with a sticky piston and returns to the byte-identical cold root", () => {
    const cycle = compileWith(
      fixtures(STICKY, [[FRONT, STONE]]),
      toggle({}, { on: { flip: { to: "off" } } }),
    )
    const root = cycle.manifest.defaultRootNodeId
    const back = branchFor(cycle, branchFor(cycle, root, "flip").targetNodeId, "flip")
    const track = trackOf(cycle, back)
    expect(track.durationGt).toBe(3)
    expect(track.core.frames[0]!.delta).toEqual([
      {
        pos: BASE,
        state: MOVING_STICKY,
        renderData: { ...pistonRender(STICKY, false, true), progress: 0.5, lastProgress: 0 },
      },
      {
        pos: FRONT,
        state: MOVING,
        renderData: { ...pistonRender(STONE, false, false), progress: 0.5, lastProgress: 0 },
      },
      { pos: FAR, state: null },
    ])
    expect(track.core.frames[2]!.delta).toEqual([
      { pos: BASE, state: STICKY },
      { pos: FRONT, state: STONE },
    ])
    expect(back.targetNodeId).toBe(root)
    expect(cycle.manifest.nodes[root]!.snapshot).toEqual({
      kind: "snapshot",
      object: { sha256: expect.any(String), bytes: expect.any(Number) },
    })
  })
})

it("drops a block pushed out of the simulation domain", () => {
  const world = placedWorld([
    [[12, 65, 5], PISTON],
    [[13, 65, 5], STONE],
  ])
  world.setBlockState([11, 65, 5], world.states.parse("minecraft:redstone_block"), NOTIFY_ALL)
  for (let tick = 0; tick < 4; tick++) world.step()
  expect(world.states.get(world.getState([12, 65, 5])).name).toBe(EXTENDED)
  expect(world.states.get(world.getState([13, 65, 5])).name).toBe(HEAD)
  expect(world.isQuiet()).toBe(true)
})

it.each([12, 13])("applies the 12-block push limit to a line of %i", (length) => {
  const cells = Array.from({ length }, (_, i): [Pos, string] => [[6 + i, 65, 5], STONE])
  const pub = compileWith(fixtures(PISTON, cells), {
    ...toggle({}, { stop: true }),
    bounds: { min: [2, 63, 2], max: [19, 69, 13] },
  })
  const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
  const track = trackOf(pub, branch)
  if (length === 12) {
    expect(track.durationGt).toBe(3)
    expect(track.core.frames[2]!.delta).toEqual([
      { pos: FRONT, state: HEAD },
      ...Array.from({ length: 12 }, (_, i) => ({ pos: [7 + i, 65, 5], state: STONE })),
    ])
  } else {
    expect(track.durationGt).toBe(0)
    expect(track.core.entryFrame.delta).toEqual([
      { pos: SWITCH, state: LEVER.replace("false", "true") },
    ])
  }
})

it("pushes branches on slime without dragging adjacent honey", () => {
  const slime = "minecraft:slime_block"
  const honey = "minecraft:honey_block"
  const above: Pos = [6, 66, 5]
  const north: Pos = [6, 65, 4]
  const south: Pos = [6, 65, 6]
  const pub = compileWith(
    fixtures(PISTON, [
      [FRONT, slime],
      [above, slime],
      [north, STONE],
      [south, honey],
    ]),
    toggle({}, { stop: true }),
  )
  const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
  const { core, events } = trackOf(pub, branch)
  expect(core.frames[2]!.delta).toEqual([
    { pos: FRONT, state: HEAD },
    { pos: [7, 65, 4], state: STONE },
    { pos: FAR, state: slime },
    { pos: [7, 66, 5], state: slime },
  ])
  expect(snapshot(pub, branch.targetNodeId)).toContainEqual({ pos: south, state: honey })
  const callback = blockEvent(events.frames[0]!, 0)
  // Up and north tie in bucket 9; insertion follows the vanilla Direction.values() order.
  expect(
    childrenOf(events.frames[0]!, callback).flatMap((e) =>
      e.kind === "world.write" && e.flags === 82 ? [e.targetPos] : [],
    ),
  ).toEqual([above, north])
})

it("breaks a fragile block at the front before inserting the moving head", () => {
  const pub = compileWith(
    fixtures(PISTON, [
      [FRONT, LEVER],
      [[6, 64, 5], STONE],
    ]),
    { ...toggle({}, { stop: true }), gamerules: { doTileDrops: false } },
  )
  const { core, events } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
  const frame = events.frames[0]!
  expect(
    childrenOf(frame, blockEvent(frame, 0))
      .filter((e) => e.kind === "world.write")
      .slice(0, 2),
  ).toMatchObject([
    { targetPos: FRONT, flags: 18, before: { state: LEVER }, after: { state: null } },
    { targetPos: FRONT, flags: 68, before: { state: null }, after: { state: MOVING } },
  ])
  expect(core.frames[2]!.delta).toEqual([{ pos: FRONT, state: HEAD }])
})

it("cancels an extension when its one-tick power window closes before block events", () => {
  const lever: Pos = [5, 65, 4]
  const start = placedWorld([
    [BASE, PISTON],
    [FRONT, STONE],
    [lever, LEVER.replace("false", "true")],
    [[5, 64, 4], STONE],
    [SWITCH, POWERED_OBSERVER],
  ])
  // At entry the lever's falling edge wakes the piston, but the observer still powers it.
  // ObserverBlock's pending shutdown is due during the next tick, before the queued BE.
  const checkpoint = start.record()
  checkpoint.blockTicks.push([SWITCH, OBSERVER, 1, 0, 0])
  checkpoint.nextSubTickOrder = 1
  const world = World.restore(start.ctx, checkpoint)
  const entry = world.entry({ id: "flip", type: "lever", at: lever })
  expect(entry.events.find((e) => e.kind === "blockEvent.enqueue")).toMatchObject({
    key: { pos: BASE, eventType: 0, data: 5 },
  })
  const tick = world.step()
  expect(
    tick.events.filter(
      (e) => e.kind === "tileTick.execute.end" || e.kind === "blockEvent.execute.end",
    ),
  ).toMatchObject([
    { kind: "tileTick.execute.end", phase: "blockTicks.run" },
    {
      kind: "blockEvent.execute.end",
      phase: "blockEvents",
      handled: false,
      reason: "extend_unpowered",
    },
  ])
  expect(tick.core.delta).toEqual([
    { pos: SWITCH, state: `${OBSERVER}[facing=west,powered=false]` },
  ])
  expect(world.isQuiet()).toBe(true)
})

it.each([1, 2])("cancels retract event %i when the piston is powered again", (eventType) => {
  const world = placedWorld([
    [BASE, EXTENDED],
    [FRONT, HEAD],
    [SWITCH, LEVER.replace("false", "true")],
    [SUPPORT, STONE],
  ])
  world.addBlockEvent(BASE, world.states.ruleset.type("minecraft:piston")!, eventType, 5)
  world.entry(null)
  const frame = world.step()
  expect(frame.events.find((e) => e.kind === "blockEvent.execute.end")).toMatchObject({
    handled: false,
    reason: "retract_powered",
  })
  expect(frame.core.delta).toEqual([])
})

it.each([
  [
    "minecraft:note_block[instrument=custom_head,note=0,powered=false]",
    "minecraft:note_block",
    "missing_custom_sound",
  ],
  [STONE, STONE, "no_handler"],
])("reports why the queued event for %s is unhandled", (state, block, reason) => {
  const world = placedWorld([[BASE, state]])
  world.addBlockEvent(BASE, world.states.ruleset.type(block)!, 0, 0)
  world.entry(null)
  const frame = world.step()
  expect(frame.events.find((e) => e.kind === "blockEvent.execute.end")).toMatchObject({
    handled: false,
    reason,
  })
  expect(frame.core.effects).toEqual([])
})

it("drops a sticky payload on a fast retract while lastProgress is zero", () => {
  const pub = compileWith(
    fixtures(STICKY, [[FRONT, STONE]]),
    toggle({ ticks: 1 }, { on: { flip: { to: "dropped" } } }, { dropped: { stop: true } }),
  )
  const root = pub.manifest.defaultRootNodeId
  const on = branchFor(pub, root, "flip")
  const off = branchFor(pub, on.targetNodeId, "flip")
  const { core, events } = trackOf(pub, off)
  const original = events.entryFrame.find((e) => e.kind === "blockEvent.enqueue")!
  expect(original).toMatchObject({
    key: { pos: BASE, eventType: 2, data: 5 },
  })
  const first = events.frames[0]!
  const callback = childrenOf(first, blockEvent(first, 2))
  expect(callback.filter((e) => e.kind === "ticker.remove")).toMatchObject([
    { targetPos: FRONT, reason: "finish" },
    { targetPos: FAR, reason: "finish" },
  ])
  const requeued = first.find((e) => e.kind === "blockEvent.enqueue")!
  expect(requeued).toMatchObject({ phase: "blockEvents", key: { pos: BASE, eventType: 2 } })
  expect(
    first.filter((e) => e.kind === "blockEvent.dequeue" || e.kind === "blockEvent.skip"),
  ).toMatchObject([
    {
      kind: "blockEvent.dequeue",
      phase: "blockEvents",
      key: { pos: BASE, eventType: 2 },
      fromEventId: [0, original.seq],
    },
    {
      kind: "blockEvent.dequeue",
      phase: "blockEvents",
      key: { pos: BASE, eventType: 2 },
      fromEventId: [1, requeued.seq],
    },
    {
      kind: "blockEvent.skip",
      phase: "blockEvents",
      key: { pos: BASE, eventType: 2 },
      reason: "type_mismatch",
      fromEventId: [1, requeued.seq],
    },
  ])
  expect(core.frames[0]!.delta).toEqual([
    {
      pos: BASE,
      state: MOVING_STICKY,
      renderData: { ...pistonRender(STICKY, false, true), progress: 0.5, lastProgress: 0 },
    },
    { pos: FRONT, state: null },
    { pos: FAR, state: STONE },
  ])
  expect(core.frames[2]!.delta).toEqual([{ pos: BASE, state: STICKY }])
})

it("queues the next piston when a moving redstone block lands, not while it is moving", () => {
  const second: Pos = [8, 65, 5]
  const redstone = "minecraft:redstone_block"
  const pub = compileWith(
    fixtures(PISTON, [
      [FRONT, redstone],
      [second, PISTON],
    ]),
    toggle({}, { stop: true }),
  )
  const { core, events, durationGt } = trackOf(
    pub,
    branchFor(pub, pub.manifest.defaultRootNodeId, "flip"),
  )
  expect(durationGt).toBe(6)
  expect(core.frames[2]!.delta).toEqual([
    { pos: FRONT, state: HEAD },
    { pos: FAR, state: redstone },
  ])
  expect(events.frames[2]!.find((e) => e.kind === "blockEvent.enqueue")).toMatchObject({
    phase: "blockEntities",
    key: { pos: second, eventType: 0 },
  })
  expect(blockEvent(events.frames[3]!, 0)).toMatchObject({
    phase: "blockEvents",
    key: { pos: second },
  })
  expect(core.frames[5]!.delta).toEqual([{ pos: [9, 65, 5], state: HEAD }])
})

it("forwards a settled head's neighbor update to its quasi-powered base", () => {
  const lever: Pos = [6, 66, 5]
  const pub = compileWith(
    [
      [BASE, EXTENDED],
      [FRONT, HEAD],
      [lever, "minecraft:lever[face=wall,facing=south,powered=true]"],
      [[6, 66, 4], STONE],
    ],
    { ...toggle({}, { stop: true }), actions: { flip: { type: "lever", at: lever } } },
  )
  const { core, events } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
  const headResponse = events.entryFrame.find(
    (e) => e.kind === "nc.respond.begin" && e.state === HEAD,
  )!
  expect(childrenOf(events.entryFrame, headResponse)).toContainEqual(
    expect.objectContaining({ kind: "nc.call", targetPos: BASE, neighborPos: lever }),
  )
  expect(blockEvent(events.frames[0]!, 1)).toMatchObject({ key: { pos: BASE, data: 5 } })
  expect(core.frames[2]!.delta).toEqual([{ pos: BASE, state: PISTON }])
})

it("restores live piston tickers in registration order after a fixed cut", () => {
  const pub = compileWith(
    fixtures(STICKY, [[FRONT, STONE]]),
    toggle({ ticks: 1 }, { next: { ticks: 2, to: "settled" } }, { settled: { stop: true } }),
  )
  const resume = Object.values(pub.manifest.branches).find(
    (b) => b.sourceNodeId !== pub.manifest.defaultRootNodeId,
  )
  const { core, events, durationGt } = trackOf(pub, resume!)
  expect(snapshot(pub, resume!.sourceNodeId).filter((c) => c.renderData)).toEqual([
    {
      pos: FRONT,
      state: MOVING_STICKY,
      renderData: { ...pistonRender(STICKY_HEAD, true, true), progress: 0.5, lastProgress: 0 },
    },
    {
      pos: FAR,
      state: MOVING,
      renderData: { ...pistonRender(STONE, true, false), progress: 0.5, lastProgress: 0 },
    },
  ])
  expect(durationGt).toBe(2)
  expect(events.frames[0]!.filter((e) => e.kind === "ticker.execute.begin")).toMatchObject([
    { targetPos: FAR, fromEventId: { origin: "checkpoint" } },
    { targetPos: FRONT, fromEventId: { origin: "checkpoint" } },
  ])
  expect(motionLabels(events.frames[0]!)).toEqual([
    [FAR, [1, 0.5]],
    [FRONT, [1, 0.5]],
  ])
  expect(core.frames[1]!.delta).toEqual([
    { pos: FRONT, state: STICKY_HEAD },
    { pos: FAR, state: STONE },
  ])
})

it("keeps the real pitch when restoring a moving note block without hashing it", () => {
  const results = [7, 12].map((pitch) => {
    const note = `minecraft:note_block[instrument=harp,note=${pitch},powered=false]`
    const pub = compileWith(
      fixtures(PISTON, [[FRONT, note]]),
      toggle({ ticks: 1 }, { next: { ticks: 2, to: "settled" } }, { settled: { stop: true } }),
    )
    const moving = branchFor(pub, pub.manifest.defaultRootNodeId, "flip").targetNodeId
    expect(snapshot(pub, moving)).toContainEqual({
      pos: FAR,
      state: MOVING,
      renderData: { ...pistonRender(note, true, false), progress: 0.5, lastProgress: 0 },
    })
    const resume = Object.values(pub.manifest.branches).find((b) => b.sourceNodeId === moving)!
    expect(trackOf(pub, resume).core.frames[1]!.delta).toContainEqual({ pos: FAR, state: note })
    return moving
  })
  expect(results[0]).toBe(results[1])
})

it("rejects a moving piston imported without its motion data", () => {
  const error = expectCode(
    () => compileWith(fixtures(PISTON, [[FRONT, MOVING]]), toggle({}, { stop: true })),
    "E_INITIAL_STATE_INCOMPLETE",
  )
  expect(error.details).toMatchObject({ pos: FRONT, state: MOVING })
})

it.each([false, true])(
  "gives the first queued piston a contested destination (reverse=%s)",
  (reverse) => {
    const power: Pos = [6, 66, 5]
    const redstone = "minecraft:redstone_block"
    const world = placedWorld([
      [BASE, PISTON],
      [FAR, PISTON.replace("east", "west")],
      [power, redstone],
    ])
    const [winner, loser] = reverse ? ([FAR, BASE] as const) : ([BASE, FAR] as const)
    const source = world.states.ruleset.type(redstone)!
    world.updateNeighbor(winner, source, power)
    world.updateNeighbor(loser, source, power)
    const entry = world.entry(null)
    expect(entry.events.filter((e) => e.kind === "blockEvent.enqueue")).toMatchObject([
      { key: { pos: winner, eventType: 0 } },
      { key: { pos: loser, eventType: 0 } },
    ])

    const { events } = world.step()
    expect(events.filter((e) => e.kind === "blockEvent.dequeue")).toMatchObject([
      { phase: "blockEvents", key: { pos: winner, eventType: 0 } },
      { phase: "blockEvents", key: { pos: loser, eventType: 0 } },
    ])
    expect(events.filter((e) => e.kind === "blockEvent.execute.end")).toMatchObject([
      { key: { pos: winner, eventType: 0 }, handled: true },
      { key: { pos: loser, eventType: 0 }, handled: false, reason: "push_failed" },
    ])
    const failed = events.filter((e) => e.kind === "blockEvent.execute.begin")[1]!
    expect(childrenOf(events, failed)).toEqual([])
    expect(world.step().core.delta).toMatchObject([
      { pos: FRONT, state: reverse ? MOVING.replace("east", "west") : MOVING },
    ])
    expect(world.step().core.delta).toEqual([
      { pos: FRONT, state: reverse ? HEAD.replace("east", "west") : HEAD },
    ])
  },
)

it("selects type 2 from zero lastProgress even before the motion has ticked", () => {
  const world = placedWorld([
    [BASE, EXTENDED.replace("minecraft:piston", "minecraft:sticky_piston")],
    [FAR, MOVING],
  ])
  world.addPiston(FAR, {
    pushed: world.states.parse(STONE),
    facing: "east",
    extending: true,
    source: false,
  })
  world.updateNeighbor(BASE, world.states.ruleset.type(STONE)!, SWITCH)
  expect(world.entry(null).events.find((e) => e.kind === "blockEvent.enqueue")).toMatchObject({
    phase: "between_ticks",
    key: { pos: BASE, eventType: 2 },
  })
})

it("selects type 2 at a two-tick cut because the payload ticked at the current time", () => {
  const pub = compileWith(
    fixtures(STICKY, [[FRONT, STONE]]),
    toggle({ ticks: 2 }, { on: { flip: { to: "dropped" } } }, { dropped: { stop: true } }),
  )
  const on = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
  expect(snapshot(pub, on.targetNodeId)).toContainEqual({
    pos: FAR,
    state: MOVING,
    renderData: { ...pistonRender(STONE, true, false), progress: 1, lastProgress: 0.5 },
  })
  const { events } = trackOf(pub, branchFor(pub, on.targetNodeId, "flip"))
  expect(events.entryFrame.find((e) => e.kind === "blockEvent.enqueue")).toMatchObject({
    phase: "between_ticks",
    key: { pos: BASE, eventType: 2 },
  })
})

it("selects type 2 when power falls in the scheduled-tick phase before the payload ticks", () => {
  const start = placedWorld([
    [BASE, STICKY],
    [FRONT, STONE],
    [SWITCH, POWERED_OBSERVER],
  ])
  const checkpoint = start.record()
  checkpoint.blockTicks.push([SWITCH, OBSERVER, 3, 0, 0])
  checkpoint.nextSubTickOrder = 1
  const world = World.restore(start.ctx, checkpoint)
  world.updateNeighbor(BASE, world.states.ruleset.type(OBSERVER)!, SWITCH)
  world.entry(null)
  world.step()
  expect(motionLabels(world.step().events)).toEqual([
    [FAR, [1, 0.5]],
    [FRONT, [1, 0.5]],
  ])
  const { events } = world.step()
  expect(events.find((e) => e.kind === "blockEvent.enqueue")).toMatchObject({
    phase: "blockTicks.run",
    key: { pos: BASE, eventType: 2 },
  })
  expect(blockEvent(events, 2)).toMatchObject({ key: { pos: BASE } })
  expect(events.filter((e) => e.kind === "ticker.remove")).toMatchObject([
    { targetPos: FRONT, reason: "finish" },
    { targetPos: FAR, reason: "finish" },
  ])
})

it("selects type 1 on an earlier ticker's update while the payload is still moving", () => {
  const early: Pos = [5, 65, 6]
  const world = placedWorld(
    fixtures(STICKY, [
      [FRONT, STONE],
      [early, MOVING],
    ]),
  )
  world.addPiston(early, {
    pushed: world.states.parse(STONE),
    facing: "east",
    extending: true,
    source: false,
  })
  world.entry({ id: "flip", ...action })
  world.step()
  expect(motionLabels(world.step().events)).toEqual([
    [early, [1, 0.5]],
    [FAR, [1, 0.5]],
    [FRONT, [1, 0.5]],
  ])
  // Remove power without giving the piston an update; the landing stone wakes it first.
  world.setBlockState(SWITCH, world.states.parse(LEVER), FORCE_STATE)
  const { events } = world.step()
  const wake = events.find((e) => e.kind === "blockEvent.enqueue")!
  expect(wake).toMatchObject({ phase: "blockEntities", key: { pos: BASE, eventType: 1 } })
  expect(wake.seq).toBeLessThan(
    events.find((e) => e.kind === "ticker.execute.begin" && e.targetPos?.[0] === 7)!.seq,
  )
  expect(blockEvent(world.step().events, 1)).toMatchObject({ key: { pos: BASE } })
})

it.each(["obsidian", "bedrock"])(
  "does not extend into %s despite its raw NORMAL behavior",
  (id) => {
    const world = placedWorld(fixtures(PISTON, [[FRONT, `minecraft:${id}`]]))
    world.entry({ id: "flip", ...action })
    world.step()
    expect(world.states.get(world.getState(BASE)).name).toBe(PISTON)
    expect(world.states.get(world.getState(FRONT)).name).toBe(`minecraft:${id}`)
  },
)

it("pushes but does not pull glazed terracotta with a sticky piston", () => {
  const glazed = "minecraft:white_glazed_terracotta[facing=north]"
  const world = placedWorld(fixtures(STICKY, [[FRONT, glazed]]))
  world.entry({ id: "flip", ...action })
  for (let i = 0; i < 3; i++) world.step()
  expect(world.states.get(world.getState(FAR)).name).toBe(glazed)
  world.entry({ id: "flip", ...action })
  for (let i = 0; i < 3; i++) world.step()
  expect(world.states.get(world.getState(FRONT)).name).toBe("minecraft:air")
  expect(world.states.get(world.getState(FAR)).name).toBe(glazed)
})

it.each(["up", "down"] as const)(
  "supports a %s-facing retracting source at the center first and across the whole face at full progress",
  (facing) => {
    const world = placedWorld([[BASE, `minecraft:moving_piston[facing=${facing},type=normal]`]])
    const piston = `minecraft:piston[extended=false,facing=${facing}]`
    world.addPiston(BASE, {
      pushed: world.states.parse(piston),
      facing,
      extending: false,
      source: true,
    })
    world.entry(null)

    // At progress zero, the long head arm extends four pixels into the otherwise empty front face.
    expect(world.sideCoversSmallSquare(BASE, facing)).toBe(true)
    expect(world.isSideSolidFullSquare(BASE, facing)).toBe(false)
    expect(world.hasTopRim(BASE)).toBe(facing === "down")
    world.step()
    expect(world.sideCoversSmallSquare(BASE, facing)).toBe(true)
    expect(world.isSideSolidFullSquare(BASE, "east")).toBe(false)
    world.step()
    // At progress one, the base's 12/16 and head's 4/16 fill all six faces together.
    expect(world.isSideSolidFullSquare(BASE, "east")).toBe(true)
    expect(world.isSideSolidFullSquare(BASE, facing)).toBe(true)
    expect(world.hasTopRim(BASE)).toBe(true)
    expect(world.step().core.delta).toEqual([{ pos: BASE, state: piston }])
  },
)

it.each([false, true])(
  "does not provide horizontal center support at zero or half progress (extending=%s)",
  (extending) => {
    const world = placedWorld([[BASE, MOVING]])
    world.addPiston(BASE, {
      pushed: world.states.parse(extending ? HEAD : PISTON),
      facing: "east",
      extending,
      source: true,
    })
    world.entry(null)

    // The slice keeps world Y. A horizontal arm spans only y=6..10, not the required y=0..10.
    const face = extending ? "west" : "east"
    expect(world.sideCoversSmallSquare(BASE, face)).toBe(false)
    world.step()
    expect(world.sideCoversSmallSquare(BASE, face)).toBe(false)
  },
)

it("supports a torch on a closed fence gate until the gate opens", () => {
  const gate = "minecraft:oak_fence_gate[facing=north,in_wall=false,open=false,powered=false]"
  const torch: Pos = [5, 66, 5]
  const pub = compileWith(
    [
      [BASE, gate],
      [torch, LIT_TORCH],
    ],
    {
      ...toggle({}, { stop: true }),
      gamerules: { doTileDrops: false },
      actions: { flip: { type: "fence_gate", at: BASE } },
    },
  )
  const { core } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
  expect(core.entryFrame.delta).toEqual([
    { pos: BASE, state: gate.replace("open=false", "open=true") },
    { pos: torch, state: null },
  ])
})

it("uses the collision shape of an unshifted closed gate payload rather than its standing sides shape", () => {
  const gate = "minecraft:oak_fence_gate[facing=north,in_wall=false,open=false,powered=false]"
  const world = placedWorld([
    [BASE, MOVING],
    [FRONT, gate],
  ])
  world.addPiston(BASE, {
    pushed: world.states.parse(gate),
    facing: "east",
    extending: true,
    source: false,
  })
  world.entry(null)
  world.step()
  expect(world.sideCoversSmallSquare(BASE, "up")).toBe(false)
  world.step()
  expect(world.sideCoversSmallSquare(BASE, "up")).toBe(true)
  expect(world.sideCoversSmallSquare(BASE, "down")).toBe(true)
  expect(world.sideCoversSmallSquare(FRONT, "down")).toBe(false)
  expect(world.hasTopRim(BASE)).toBe(false)
})

it("uses the shorter collision shape of moving mud rather than its full standing faces", () => {
  const mud = "minecraft:mud"
  const world = placedWorld([
    [BASE, MOVING],
    [FRONT, mud],
  ])
  world.addPiston(BASE, {
    pushed: world.states.parse(mud),
    facing: "east",
    extending: true,
    source: false,
  })
  world.entry(null)
  world.step()
  expect(world.isSideSolidFullSquare(BASE, "west")).toBe(false)
  expect(world.sideCoversSmallSquare(BASE, "west")).toBe(false)
  expect(world.hasTopRim(BASE)).toBe(false)

  world.step()
  expect(world.isSideSolidFullSquare(FRONT, "up")).toBe(true)
  expect(world.isSideSolidFullSquare(BASE, "up")).toBe(false)
  expect(world.hasTopRim(BASE)).toBe(false)
  expect(world.isSideSolidFullSquare(BASE, "down")).toBe(true)
})

it("finishes a replaced b36 without overwriting its replacement or running its ticker", () => {
  const world = placedWorld(fixtures(PISTON, [[FRONT, STONE]]))
  world.entry({ id: "flip", ...action })
  world.step()
  world.setBlockState(FAR, world.states.parse("minecraft:glass"), FORCE_STATE)
  const { core, events } = world.step()
  expect(events.filter((e) => e.kind === "ticker.remove")).toMatchObject([
    { targetPos: FAR, reason: "finish" },
  ])
  expect(motionLabels(events)).toEqual([[FRONT, [1, 0.5]]])
  expect(core.delta).toContainEqual({ pos: FAR, state: "minecraft:glass" })
  expect(world.step().core.delta).toEqual([{ pos: FRONT, state: HEAD }])
})

it("keeps both pushed states when a moving piston is replaced within one frame", () => {
  const world = placedWorld([])
  world.setBlockState(BASE, world.states.parse(MOVING), FORCE_STATE)
  world.addPiston(BASE, {
    pushed: world.states.parse(STONE),
    facing: "east",
    extending: true,
    source: false,
  })
  world.setBlockState(BASE, world.states.parse(MOVING_STICKY), FORCE_STATE)
  world.addPiston(BASE, {
    pushed: world.states.parse(STICKY),
    facing: "east",
    extending: false,
    source: true,
  })

  expect(world.entry(null).core.writes).toEqual([
    { pos: BASE, state: MOVING, renderData: landingRender(STONE, true, false) },
    { pos: BASE, state: MOVING_STICKY, renderData: landingRender(STICKY, false, true) },
  ])
})

it("writes the unsupported payload with force flags before breaking it on natural landing", () => {
  const world = placedWorld(fixtures(PISTON))
  world.entry({ id: "flip", ...action })
  world.step()
  world.step()
  world.setBlockState(BASE, world.states.parse(STONE), FORCE_STATE)
  const { core, events } = world.step()
  const landing = events.find((e) => e.kind === "ticker.execute.begin")!
  const calls = childrenOf(events, landing)
  const behind = calls.find(
    (e) => e.kind === "pp.call" && e.mode === "direct" && e.callbackDirection === "west",
  )!
  expect(childrenOf(events, behind)).toContainEqual(
    expect.objectContaining({ kind: "pp.respond.end", returned: "minecraft:air" }),
  )
  expect(calls.filter((e) => e.kind === "world.write" || e.kind === "nc.call")).toMatchObject([
    { kind: "world.write", flags: 84, targetPos: FRONT, after: { state: HEAD } },
    { kind: "world.write", flags: 3, targetPos: FRONT, after: { state: null } },
    {
      kind: "nc.call",
      updateCore: FRONT,
      sourceBlock: "minecraft:piston_head",
      callSite: "set_block_state",
    },
  ])
  expect(core.delta).toContainEqual({ pos: FRONT, state: null })
})

it("clears signed-coordinate push branches and sends their shape updates in Java bucket order", () => {
  const lever: Pos = [-2, 0, 0]
  const above: Pos = [0, 1, 0]
  const north: Pos = [0, 0, -1]
  const south: Pos = [0, 0, 1]
  const pub = compileWith(
    [
      [lever, LEVER],
      [[-2, -1, 0], STONE],
      [[-1, 0, 0], PISTON],
      [[0, 0, 0], "minecraft:slime_block"],
      [above, STONE],
      [north, STONE],
      [south, STONE],
    ],
    {
      ...toggle({}, { stop: true }),
      actions: { flip: { type: "lever", at: lever } },
      bounds: { min: [-4, -2, -3], max: [4, 3, 3] },
    },
  )
  const { events } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
  const frame = events.frames[0]!
  const calls = childrenOf(frame, blockEvent(frame, 0))
  // Direction.values inserts up, north, south. Vec3i hashes 31, -961, 961 spread into bins 15, 0, 1.
  expect(
    calls.flatMap((e) => (e.kind === "world.write" && e.flags === 82 ? [e.targetPos] : [])),
  ).toEqual([north, south, above])
  expect(
    calls.flatMap((e) =>
      e.kind === "pp.call" && e.neighborState === "minecraft:air" && e.updateDepth === 512
        ? [e.updateCore]
        : [],
    ),
  ).toEqual([north, south, above].flatMap((pos) => Array.from({ length: 6 }, () => pos)))
})

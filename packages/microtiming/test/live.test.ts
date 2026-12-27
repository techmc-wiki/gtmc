import { expect, it, vi } from "vite-plus/test"

import { compile } from "../src"
import {
  type ActionInput,
  coldWorld,
  createRuleset,
  decodeLitematic,
  LiveSession,
  type PageMessage,
  parseSidecar,
  type SimContext,
  startWorker,
  StateTable,
  type WorkerMessage,
  World,
} from "../src/live"
import { prepareLive } from "../src/live/context"
import { TickRandomness } from "../src/live/random"
import { sampleRandomTicks } from "../src/live/random-ticks"
import { SMOKE_TICKS } from "../src/live/smoke"
import { buildTrace, type Pos, type TraceEvent } from "../src/wire"
import { blueprintOf, compileGraph, expectCode, runsOf } from "./helpers"
import { json } from "./litematic"

const start: ActionInput = { id: "start", type: "lever", at: [0, 2, -1] }
const bounds = { min: [-2, 0, -3], max: [5, 4, 4] } satisfies SimContext["bounds"]
const clock: [Pos, string][] = [
  [start.at, "minecraft:lever[face=wall,facing=north,powered=true]"],
  [[0, 2, 0], "minecraft:stone"],
  [[1, 2, 0], "minecraft:redstone_wall_torch[facing=east,lit=false]"],
  [[0, 2, 1], "minecraft:repeater[delay=4,facing=south,locked=false,powered=false]"],
  [[0, 2, 2], "minecraft:redstone_wire[east=side,north=side,power=0,south=none,west=none]"],
  [[1, 2, 2], "minecraft:redstone_wire[east=none,north=side,power=0,south=none,west=side]"],
  [[1, 2, 1], "minecraft:redstone_wire[east=none,north=none,power=0,south=side,west=none]"],
  [[0, 1, 1], "minecraft:stone"],
  [[0, 1, 2], "minecraft:stone"],
  [[1, 1, 2], "minecraft:stone"],
  [[1, 1, 1], "minecraft:stone"],
]

function machine() {
  const dropper: Pos = [2, 2, 0]
  const hopper: Pos = [3, 2, 0]
  const blueprint = blueprintOf(
    [
      ...clock,
      [dropper, "minecraft:dropper[facing=east,triggered=false]"],
      [hopper, "minecraft:hopper[enabled=true,facing=west]"],
    ],
    [
      [
        dropper,
        {
          id: "minecraft:dropper",
          Items: [
            { Slot: 1, id: "minecraft:stone", Count: 1 },
            { Slot: 7, id: "minecraft:granite", Count: 1 },
          ],
        },
      ],
      [hopper, { id: "minecraft:hopper", Items: [], TransferCooldown: 0 }],
    ],
  )
  const ruleset = createRuleset()
  return coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds, placementOffset: [0, 0, 0] },
    decodeLitematic(blueprint),
  )
}

it("keeps live cores identical with detail off through 108 ticks of random dropper draws", () => {
  const cold = machine()
  const checkpoint = cold.record()
  const detailed = new LiveSession(cold.ctx, checkpoint, 42)
  const compact = new LiveSession(cold.ctx, checkpoint, 42)
  detailed.setDetail(true)
  detailed.click(start)
  compact.click(start)
  const outcomes = new Set<number>()
  for (let tick = 1; tick <= 108; tick++) {
    const on = detailed.advance()
    const off = compact.advance()
    expect(off).toEqual({
      tick,
      click: on.click && { core: on.click.core, events: [] },
      frame: { core: on.frame.core, events: [] },
    })
    for (const event of on.frame.events) {
      if (event.kind === "random.pick") outcomes.add(event.outcome)
    }
  }
  expect(outcomes).toEqual(new Set([0, 1]))
})

function replayEventsMatch(replayed: TraceEvent[], original: TraceEvent[]) {
  expect(replayed).toHaveLength(original.length)
  for (const [index, event] of replayed.entries()) {
    const before = original[index]!
    const origin = event.fromEventId
    const checkpoint = origin !== null && "origin" in origin
    const item = "item" in event && event.item
    const previous = "item" in before && before.item
    expect({
      ...event,
      ...(checkpoint && { fromEventId: before.fromEventId }),
      ...(item &&
        previous &&
        "subTickOrder" in item &&
        "subTickOrder" in previous && {
          item: { ...item, subTickOrder: previous.subTickOrder },
        }),
    }).toEqual(before)
  }
}

it("replays a detailed click immediately after a checkpoint with the same IDs and trace tree", () => {
  const cold = machine()
  const session = new LiveSession(cold.ctx, cold.record(), 42)
  session.setDetail(true)
  for (let tick = 1; tick < 59; tick++) session.advance()
  session.click(start)
  session.advance()
  const before = session.advance()
  session.click(start)
  const actual = session.advance()
  const [replay] = session.replay(61, 61, true)
  expect(before.frame.events.length).toBeGreaterThan(0)
  expect(actual.click?.events[0]).toMatchObject({
    kind: "action.begin",
    tick: 60,
    seq: before.frame.events.length,
  })
  expect(replay?.tick).toBe(61)
  expect(replay?.click?.core).toEqual(actual.click?.core)
  expect(replay?.frame.core).toEqual(actual.frame.core)
  replayEventsMatch(replay!.click!.events, actual.click!.events)
  replayEventsMatch(replay!.frame.events, actual.frame.events)
  const click = replay!.click!
  const [trace] = buildTrace(
    { entryFrame: click.core, frames: [] },
    { entryFrame: click.events, frames: [] },
  )
  expect(trace.roots.map(({ event }) => event.kind)).toEqual(["action.begin"])
  expect(trace.roots[0]?.children.map(({ event }) => event.kind)).toContain("world.write")
})

it("rewinds to the same next frame, drops later clicks, and accepts a different click", () => {
  const cold = machine()
  const session = new LiveSession(cold.ctx, cold.record(), 42)
  session.setDetail(true)
  session.click(start)
  const first = session.advance()
  const second = session.advance()
  session.click({ ...start, id: "third" })
  session.click({ ...start, id: "fourth" })
  expect(
    [session.advance(), session.advance()].map(({ tick, click }) => ({
      tick,
      event: click?.events[0],
    })),
  ).toMatchObject([
    { tick: 3, event: { kind: "action.begin", actionId: "third" } },
    { tick: 4, event: { kind: "action.begin", actionId: "fourth" } },
  ])

  session.rewind(1)
  expect(session.advance()).toEqual(second)
  expect(session.advance().click).toBeNull()
  session.rewind(1)
  session.click(start)
  const changed = session.advance()
  expect(changed.click?.core.delta).toContainEqual({ pos: start.at, state: clock[0]![1] })
  expect(session.snapshot(2)).toEqual(expect.arrayContaining(changed.click!.core.delta))
  session.reset()
  expect(session.window()).toEqual({ oldest: 0, newest: 0 })
  session.click(start)
  expect(session.advance()).toEqual(first)
})

it.each([
  ["lever", [0, 1, 0], "E_ACTION_TARGET", "type_mismatch"],
  ["door", [6, 1, 0], "E_ACTION_OUTSIDE", undefined],
] as const)("rejects invalid live %s targets before simulation", (type, at, code, reason) => {
  const blueprint = decodeLitematic(
    blueprintOf([
      [[0, 0, 0], "minecraft:stone"],
      [[0, 1, 0], "minecraft:stone_button[face=floor,facing=north,powered=true]"],
    ]),
  )
  const sidecar = parseSidecar(json({ mode: "live", bounds, actions: { use: { type, at } } }))
  const error = expectCode(() => prepareLive(blueprint, sidecar), code)
  expect(error.details).toMatchObject({ pointer: "/actions/use", pos: at })
  expect(error.details.reason).toBe(reason)
})

it("accepts a button saved while pressed as a live target", () => {
  const blueprint = decodeLitematic(
    blueprintOf([
      [[0, 0, 0], "minecraft:stone"],
      [[0, 1, 0], "minecraft:stone_button[face=floor,facing=north,powered=true]"],
    ]),
  )
  const actions = { use: { type: "button", at: [0, 1, 0] } }
  const { ctx, cold } = prepareLive(
    blueprint,
    parseSidecar(json({ mode: "live", bounds, actions })),
  )
  const session = new LiveSession(ctx, cold.record(), 0)
  session.click({ id: "use", type: "button", at: [0, 1, 0] })
  expect(session.advance().click).toBeNull()
})

it("ignores a queued click after a piston destroys the button, including on replay", () => {
  const flip: ActionInput = { id: "flip", type: "lever", at: [-1, 1, 0] }
  const press: ActionInput = { id: "press", type: "button", at: [1, 1, 0] }
  const blueprint = blueprintOf([
    [[-1, 0, 0], "minecraft:stone"],
    [flip.at, "minecraft:lever[face=floor,facing=north,powered=false]"],
    [[0, 1, 0], "minecraft:piston[extended=false,facing=east]"],
    [[1, 0, 0], "minecraft:stone"],
    [press.at, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
  ])
  const actions = {
    flip: { type: flip.type, at: flip.at },
    press: { type: press.type, at: press.at },
  }
  const sidecar = parseSidecar(json({ mode: "live", bounds, actions }))
  const { cold, ctx } = prepareLive(decodeLitematic(blueprint), sidecar)
  const session = new LiveSession(ctx, cold.record(), 42)
  session.click(flip)
  session.click(press)
  session.advance()
  const skipped = session.advance()
  expect(skipped.click).toBeNull()
  expect(session.replay(2, 2, false)).toEqual([skipped])
  session.rewind(1)
  session.click(press)
  expect(session.advance()).toEqual(skipped)
  session.click(flip)
  expect(session.advance().click?.core.delta).toContainEqual({
    pos: flip.at,
    state: "minecraft:lever[face=floor,facing=north,powered=false]",
  })
})

it("smoke-tests actions beyond the tick budget instead of leaving the last click queued", () => {
  const blueprint = blueprintOf([
    [
      [0, 1, 0],
      "minecraft:oak_trapdoor[facing=north,half=bottom,open=false,powered=false,waterlogged=false]",
    ],
    [[2, 0, 0], "minecraft:stone"],
    [[2, 1, 0], "minecraft:stone_button[face=floor,facing=north,powered=false]"],
  ])
  // Only the final button's neighbor notifications exceed the work limit.
  const actions: Record<string, { type: string; at: Pos }> = {
    press: { type: "button", at: [2, 1, 0] },
  }
  for (let i = 0; i < SMOKE_TICKS; i++) {
    actions[`open-${i}`] = { type: "trapdoor", at: [0, 1, 0] }
  }
  const sidecar = json({
    mode: "live",
    bounds,
    actions,
    frameWorkLimit: 16,
    gamerules: { randomTickSpeed: 0 },
  })
  const error = expectCode(() => compile({ blueprint, sidecar }), "E_TICK_WORK_LIMIT")
  expect(error.details.tick).toBe(SMOKE_TICKS)
})

it("retains only the last 20 checkpoints and replays from the oldest one", () => {
  const ruleset = createRuleset()
  const ctx: SimContext = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [0, 0, 0], max: [0, 0, 0] },
    placementOffset: [0, 0, 0],
  }
  const session = new LiveSession(ctx, new World(ctx).record(), 42)
  let tick61
  for (let tick = 1; tick <= 1201; tick++) {
    const item = session.advance()
    if (tick === 61) tick61 = item
  }
  expect(session.window()).toEqual({ oldest: 60, newest: 1201 })
  expect(session.replay(61, 61, false)).toEqual([tick61])
  expect(session.snapshot(60)).toEqual([])
})

it("samples only eligible positions, deterministically across clipped chunk sections", () => {
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const world = new World({
    ruleset,
    states,
    bounds: { min: [-1, 15, 0], max: [0, 16, 0] },
    placementOffset: [-1, 15, 0],
  })
  const low: Pos = [-1, 15, 0]
  const high: Pos = [0, 16, 0]
  const leaves = states.parse("minecraft:oak_leaves[distance=7,persistent=false,waterlogged=false]")
  world.place(low, leaves)
  world.place(high, leaves)
  world.place([0, 15, 0], states.with(leaves, "persistent", "true"))
  const random = new TickRandomness(42)
  random.begin(9, "randomTicks")
  expect([...sampleRandomTicks(world, random.stream(), 0)]).toEqual([])
  random.begin(9, "randomTicks")
  const sampled = [...sampleRandomTicks(world, random.stream(), 16_384)]
  random.begin(9, "randomTicks")
  expect([...sampleRandomTicks(world, random.stream(), 16_384)]).toEqual(sampled)
  expect(new Set(sampled.map((pos) => pos.join()))).toEqual(new Set([low.join(), high.join()]))
  random.begin(9, "randomTicks")
  const { events } = world.step(sampleRandomTicks(world, random.stream(), 16_384))
  const decays = events.filter((e) => e.kind === "randomTick.begin").map((e) => e.targetPos)
  expect(decays).toHaveLength(2)
  expect(decays).toEqual(expect.arrayContaining([low, high]))
})

it("checks random decay after a scheduled leaf tick reconnects it to a log", () => {
  const random = new TickRandomness(42)
  random.begin(1, "randomTicks")
  const bits = random.stream().nextInt(4096)
  const pos: Pos = [bits & 15, (bits >> 4) & 15, bits >> 8]
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const world = new World({
    ruleset,
    states,
    bounds: { min: [0, 0, 0], max: [15, 15, 15] },
    placementOffset: [0, 0, 0],
    gamerules: { doTileDrops: false, randomTickSpeed: 1 },
  })
  const leaf = states.parse("minecraft:oak_leaves[distance=7,persistent=false,waterlogged=false]")
  world.place(pos, leaf)
  world.place([pos[0] ^ 1, pos[1], pos[2]], states.parse("minecraft:oak_log[axis=y]"))
  world.scheduleBlockTick(pos, states.typeOf(leaf), 1)
  const session = new LiveSession(world.ctx, world.record(), 42)
  const { core } = session.advance().frame
  expect(core.delta).toEqual([
    { pos, state: "minecraft:oak_leaves[distance=1,persistent=false,waterlogged=false]" },
  ])
  const replay = session.replay(1, 1, true)[0]!.frame
  expect(replay.core).toEqual(core)
  expect(replay.events.some((event) => event.kind === "randomTick.begin")).toBe(false)
})

it("waits only while nothing, random ticks included, can change the world", () => {
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const ctx: SimContext = {
    ruleset,
    states,
    bounds: { min: [0, 0, 0], max: [1, 0, 0] },
    placementOffset: [0, 0, 0],
  }
  const world = new World(ctx)
  world.place([0, 0, 0], states.parse("minecraft:stone"))
  expect(new LiveSession(ctx, world.record(), 42).waiting).toBe(true)

  world.place(
    [1, 0, 0],
    states.parse("minecraft:oak_leaves[distance=7,persistent=false,waterlogged=false]"),
  )
  const decaying = new LiveSession(ctx, world.record(), 42)
  expect(decaying.waiting).toBe(false)

  const idle = new LiveSession(ctx, new World(ctx).record(), 42)
  idle.click({ id: "none", type: "lever", at: [0, 0, 0] })
  expect(idle.waiting).toBe(false)
})

it("posts every unsupported block inside the bounds when opening fails", () => {
  const posted: WorkerMessage[] = []
  const scope: Parameters<typeof startWorker>[0] = {
    postMessage(message) {
      posted.push(message)
    },
    onmessage: null,
  }
  startWorker(scope)
  const blueprint = blueprintOf([
    [[0, 0, 0], "minecraft:lava[level=0]"],
    [[1, 0, 0], "example:machine"],
    [[2, 0, 0], "minecraft:lava[level=8]"],
    [[6, 0, 0], "example:outside"],
  ])
  const sidecar = json({ mode: "live", bounds, placementOffset: [4, 30, -8] })
  scope.onmessage!(new MessageEvent("message", { data: { type: "open", blueprint, sidecar } }))
  expect(posted).toEqual([
    {
      type: "failed",
      tick: 0,
      code: "E_UNSUPPORTED_MECHANISM",
      message: "unsupported blocks: minecraft:lava, example:machine",
      details: {
        blocks: [
          { block: "minecraft:lava", count: 2, at: [0, 0, 0] },
          { block: "example:machine", count: 1, at: [1, 0, 0] },
        ],
      },
    },
  ])
})

it("waits at a frozen cold state, then batches no more than two ticks ahead of playback", async () => {
  vi.useFakeTimers()
  try {
    const posted: WorkerMessage[] = []
    const scope: Parameters<typeof startWorker>[0] = {
      postMessage(message) {
        posted.push(message)
      },
      onmessage: null,
    }
    const send = (data: PageMessage) => scope.onmessage!(new MessageEvent("message", { data }))
    const ticks = () => posted.filter((message) => message.type === "ticks")
    const sidecar = json({
      bounds,
      mode: "live",
      seed: 42,
      actions: { start: { type: start.type, at: start.at } },
    })
    startWorker(scope)
    send({ type: "open", blueprint: blueprintOf(clock), sidecar })
    expect(posted[0]).toMatchObject({ type: "ready", actions: [start], bounds })
    await vi.advanceTimersByTimeAsync(2000)
    expect(ticks()).toEqual([])
    expect(posted.findLast((message) => message.type === "window")).toEqual({
      type: "window",
      oldest: 0,
      newest: 0,
      waiting: true,
    })
    expect(posted.some((message) => message.type === "stats")).toBe(false)

    send({ type: "click", actionId: "start" })
    await vi.advanceTimersByTimeAsync(0)
    let batches = ticks()
    expect(batches.map(({ items }) => items.map(({ tick }) => tick))).toEqual([[1, 2]])
    expect(batches[0]?.items.map((item) => item.detail)).toEqual([undefined, undefined])
    expect(batches[0]?.items[0]?.click?.core.delta).toContainEqual({
      pos: start.at,
      state: "minecraft:lever[face=wall,facing=north,powered=false]",
    })
    expect(posted.findLast((message) => message.type === "window")).toMatchObject({
      waiting: false,
    })

    send({ type: "played", tick: 1 })
    await vi.advanceTimersByTimeAsync(0)
    batches = ticks()
    expect(batches.map(({ items }) => items.map(({ tick }) => tick))).toEqual([[1, 2], [3]])

    send({ type: "rewind", tick: 0 })
    await vi.advanceTimersByTimeAsync(0)
    expect(ticks()).toEqual(batches)
    send({ type: "click", actionId: "start" })
    send({ type: "played", tick: 0 })
    await vi.advanceTimersByTimeAsync(0)
    const replacement = ticks().at(-1)?.items[0]
    expect(replacement).toMatchObject({
      tick: 1,
      click: {
        core: {
          delta: expect.arrayContaining([
            { pos: start.at, state: "minecraft:lever[face=wall,facing=north,powered=false]" },
          ]),
        },
      },
    })
  } finally {
    vi.useRealTimers()
  }
})

it("projects a replayed button tick like the graph publisher and seeds the pending release", async () => {
  const at: Pos = [0, 1, 0]
  const fixtureBounds = { min: [-2, 0, -2], max: [2, 3, 2] }
  const blueprint = blueprintOf([
    [[0, 0, 0], "minecraft:stone"],
    [at, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
  ])
  const actions = { press: { type: "button", at } }
  const publication = compileGraph({
    blueprint,
    sidecar: json({
      bounds: fixtureBounds,
      actions,
      defaultRoot: "cold",
      nodes: {
        cold: { on: { press: { ticks: 1, to: "stop" } } },
        stop: { stop: true },
      },
    }),
  })
  const branch = Object.values(publication.manifest.branches)[0]!
  const { lower: run } = runsOf(publication, branch)
  const snapshot = publication.manifest.nodes[branch.sourceNodeId]!.snapshot.object.sha256
  const source = JSON.parse(
    new TextDecoder().decode(publication.objects.get(`${snapshot}/snapshot.json`)!.bytes),
  )

  vi.useFakeTimers()
  try {
    const posted: WorkerMessage[] = []
    const scope: Parameters<typeof startWorker>[0] = {
      postMessage: (message) => {
        posted.push(message)
      },
      onmessage: null,
    }
    const send = (data: PageMessage) => scope.onmessage!(new MessageEvent("message", { data }))
    startWorker(scope)
    send({
      type: "open",
      blueprint,
      sidecar: json({ mode: "live", bounds: fixtureBounds, actions, seed: 42 }),
    })
    send({ type: "detail", on: true })
    send({ type: "click", actionId: "press" })
    await vi.advanceTimersByTimeAsync(0)
    send({ type: "replay", from: 1, to: 2, detail: true })
    const replayed = posted.at(-1)
    if (replayed?.type !== "replayed" || !replayed.detail) {
      throw new Error("expected a detailed replay")
    }
    expect(replayed.queueSeed).toEqual({
      blockTicks: source.blockTicks ?? [],
      blockEvents: source.blockEvents ?? [],
    })
    expect(replayed.projections[0]).toEqual({
      tick: 1,
      core: run.core,
      steps: run.steps,
      view: run.view,
    })
    expect(replayed.projections[1]?.tick).toBe(2)
    send({ type: "replay", from: 2, to: 2, detail: true })
    expect(posted.at(-1)).toMatchObject({
      type: "replayed",
      detail: true,
      queueSeed: { blockTicks: [[at, "minecraft:stone_button", 20, 0, 0]], blockEvents: [] },
    })

    const batch = posted.find((message) => message.type === "ticks")!
    for (const item of batch.items) {
      send({ type: "replay", from: item.tick, to: item.tick, detail: true })
      const replay = posted.at(-1)
      if (replay?.type !== "replayed" || !replay.detail) {
        throw new Error("expected a detailed replay")
      }
      send({ type: "snapshot", tick: item.tick - 1 })
      const before = posted.at(-1)
      if (before?.type !== "snapshot") throw new Error("expected a snapshot")
      expect(item.detail).toEqual({
        projection: replay.projections[0],
        queueSeed: replay.queueSeed,
        cells: before.cells,
      })
    }

    send({ type: "detail", on: false })
    send({ type: "played", tick: 1 })
    await vi.advanceTimersByTimeAsync(0)
    const next = posted.findLast((message) => message.type === "ticks")?.items[0]
    expect(next?.tick).toBe(3)
    expect(next?.detail).toBeUndefined()

    send({ type: "detail", on: true })
    send({ type: "played", tick: 18 })
    await vi.advanceTimersByTimeAsync(0)
    const release = posted.findLast((message) => message.type === "ticks")?.items.at(-1)
    expect(release?.detail?.projection.view[0]).toMatchObject({
      tick: 20,
      roots: expect.arrayContaining([
        expect.objectContaining({
          key: "tileTick.dequeue",
          params: { origin: [0, expect.any(Number)] },
        }),
      ]),
    })
    send({ type: "click", actionId: "press" })
    send({ type: "played", tick: 20 })
    await vi.advanceTimersByTimeAsync(0)
    const second = posted.findLast((message) => message.type === "ticks")?.items[0]
    expect(second?.tick).toBe(21)
    const entry = second?.detail?.projection.view[0]
    expect(entry?.tick).toBe(20)
    expect(entry?.roots[0]?.children.find((node) => node.key === "tileTick.enqueue")).toMatchObject(
      {
        params: { dueTick: 40 },
      },
    )
  } finally {
    vi.useRealTimers()
  }
})

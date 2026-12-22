import { expect, it } from "vite-plus/test"

import { checkpointIdentity } from "../src/graph/identity"
import { coldWorld, resolveBots } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { parseSidecar } from "../src/import/sidecar"
import { LiveSession } from "../src/live"
import { createRuleset, StateTable } from "../src/rules"
import { buildTrace, buildTraceView, formatTraceText, type Pos } from "../src/wire"
import { FORCE_STATE, World } from "../src/world/world"
import { blueprintOf, branchFor, childrenOf, compileWith, expectCode, trackOf } from "./helpers"
import { json } from "./litematic"

const sapling = "minecraft:oak_sapling[stage=0]"
const bounds = { min: [0, 0, 0], max: [4, 2, 2] } as const
const action = { type: "lever", at: [4, 1, 0] } satisfies { type: "lever"; at: Pos }
const sidecar = {
  bounds,
  defaultRoot: "root",
  actions: { click: action },
  nodes: { root: { on: { click: { to: "end", ticks: 10 } } }, end: { stop: true } },
}
const planting = { block: sapling, at: [[0, 1, 0]] }
const positions: readonly Pos[] = [
  [2, 1, 0],
  [0, 1, 0],
  [1, 1, 0],
]
const lever = "minecraft:lever[face=floor,facing=north,powered=false]"

function structure(soil: string): [Pos, string][] {
  return [
    ...positions.map(([x]): [Pos, string] => [[x, 0, 0], soil]),
    [[4, 0, 0], "minecraft:stone"],
    [action.at, lever],
  ]
}

function interaction(
  use: string,
  at: readonly Pos[] = positions,
  stage?: string,
  block = sapling,
  extra: object = {},
) {
  return { ...sidecar, bots: { planter: { use, stage, place: { block, at }, ...extra } } }
}

function cold(use: string, soil = "minecraft:dirt", extra: object = {}) {
  const parsed = parseSidecar(json(interaction(use, positions, undefined, sapling, extra)))
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const ctx = {
    ruleset,
    states,
    bounds: parsed.bounds,
    placementOffset: parsed.placementOffset,
    bots: resolveBots({ ruleset, states }, parsed.bots),
  }
  return coldWorld(ctx, decodeLitematic(blueprintOf(structure(soil))))
}

it.each([
  [{ use: "interval 0" }, "use"],
  [{ use: "interval x" }, "use"],
  [{ use: "interval 1\n" }, "use"],
  [{ use: "interval 72001" }, "use"],
  [{ use: "hold" }, "use"],
  [{ stage: "world" }, "stage"],
  [{ place: { ...planting, at: [] } }, "place/at"],
  [{ place: { ...planting, at: [[5, 1, 0]] } }, "place/at/0"],
  [{ place: { ...planting, extra: true } }, "place/extra"],
  [{ when: [] }, "when"],
  [{ when: [{ at: [5, 1, 0], props: { powered: "true" } }] }, "when/0/at"],
  [{ when: [{ at: action.at, props: {} }] }, "when/0/props"],
  [{ when: [{ at: action.at, props: { powered: true } }] }, "when/0/props/powered"],
  [{ delay: -1 }, "delay"],
  [{ delay: 72001 }, "delay"],
  [{ delay: "600" }, "delay"],
])("rejects malformed bot settings: %j", (override, pointer) => {
  const bytes = json({
    ...sidecar,
    bots: { planter: { use: "once", place: planting, ...override } },
  })
  expect(expectCode(() => parseSidecar(bytes), "E_INTERACTION_SCHEMA").details.pointer).toBe(
    "/bots/planter/" + pointer,
  )
})

it("offsets the bot positions and accepts both endpoints of the bounds", () => {
  const parsed = parseSidecar(
    json({
      ...interaction("interval 72000", [
        [0, 0, 0],
        [4, 2, 2],
      ]),
      placementOffset: [5, 10, -5],
    }),
  )
  expect(parsed.bots.get("planter")).toMatchObject({
    at: [
      [5, 10, -5],
      [9, 12, -3],
    ],
    use: { kind: "interval", ticks: 72_000 },
  })
})

it.each([
  ["minecraft:stone", "bot cannot place minecraft:stone"],
  ["minecraft:missing_block", "unsupported block minecraft:missing_block"],
])("reports unplaceable block %s at its declaration", (block, message) => {
  const error = expectCode(
    () =>
      compileWith(structure("minecraft:dirt"), interaction("once", positions, undefined, block)),
    "E_UNSUPPORTED_MECHANISM",
  )
  expect(error.message).toContain(message)
  expect(error.details.pointer).toBe("/bots/planter/place/block")
})

it("rejects a malformed block property at the block pointer", () => {
  const error = expectCode(
    () =>
      compileWith(
        structure("minecraft:dirt"),
        interaction("once", positions, undefined, "minecraft:oak_sapling[stage]"),
      ),
    "E_INTERACTION_SCHEMA",
  )
  expect(error.details.pointer).toBe("/bots/planter/place/block")
})

it("publishes continuous bot placements in declaration order with causal updates", () => {
  const pub = compileWith(structure("minecraft:dirt"), interaction("continuous"))
  const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "click")
  const { core, events } = trackOf(pub, branch)
  const frames = buildTrace(core, events)
  const placements = frames.flatMap(({ roots }) =>
    roots.filter(({ event }) => event.kind === "bot.use.begin"),
  )
  expect(placements.map(({ event, block }) => [event.tick, block?.pos])).toEqual([
    [1, positions[0]],
    [5, positions[1]],
    [9, positions[2]],
  ])
  for (const { event, children, closing } of placements) {
    expect(event).toMatchObject({
      phase: "entities",
      parent: null,
      sourcePos: null,
      state: sapling,
    })
    expect(children.map((row) => row.event.kind)).toEqual(
      expect.arrayContaining(["world.write", "nc.call", "pp.call"]),
    )
    expect(children[0].event).toMatchObject({ after: { state: sapling } })
    expect(closing?.event).toMatchObject({ kind: "bot.use.end", bot: "planter" })
  }
  expect(core.frames.every((frame) => frame.entities === undefined)).toBe(true)
  const view = buildTraceView(frames)
  const summary = formatTraceText(view, { mode: "compact", lang: "en" })
  expect(summary.match(/bot planter places/g)).toHaveLength(3)
  expect(formatTraceText(view, { mode: "full", lang: "zh" })).toContain("假人 planter 放置完成")
})

it.each([
  ["interval 1", [1, 2]],
  ["interval 3", [3, 6]],
])("runs %s on the expected entity ticks", (use, ticks) => {
  const pub = compileWith(structure("minecraft:dirt"), interaction(use, positions.slice(0, 2)))
  const { events } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "click"))
  expect(
    events.frames
      .flat()
      .filter((event) => event.kind === "bot.use.begin")
      .map(({ tick }) => tick),
  ).toEqual(ticks)
})

it("uses once, skips an occupied cell, and does not retry after the sapling is removed", () => {
  const world = cold("once")
  world.place(positions[0], world.states.parse("minecraft:stone"))
  expect(world.step().core.delta).toEqual([{ pos: positions[1], state: sapling }])
  world.setBlockState(positions[1], world.states.parse("minecraft:air"), FORCE_STATE)
  expect(world.step().core.delta).toEqual([{ pos: positions[1], state: null }])
})

it("does not place or log bot use over stone", () => {
  const world = cold("continuous", "minecraft:stone")
  const frame = world.step()
  expect(frame.core.delta).toEqual([])
  expect(frame.events.filter(({ kind }) => kind.startsWith("bot.use."))).toEqual([])
})

const leverOn = { at: action.at, props: { face: "floor", powered: "true" } }

it("acts only while every when condition holds", () => {
  const world = cold("continuous", "minecraft:dirt", { when: [leverOn] })
  expect(world.step().core.delta).toEqual([])
  world.place(
    action.at,
    world.states.parse("minecraft:lever[face=floor,facing=north,powered=true]"),
  )
  expect(world.step().core.delta).toEqual([{ pos: positions[0], state: sapling }])
})

it("starts after `delay` ticks of holding conditions and restarts the count when one fails", () => {
  const world = cold("continuous", "minecraft:dirt", { when: [leverOn], delay: 2 })
  const on = world.states.parse("minecraft:lever[face=floor,facing=north,powered=true]")
  const off = world.states.parse("minecraft:lever[face=floor,facing=north,powered=false]")
  world.place(action.at, on)
  expect(world.step().core.delta).toEqual([])
  world.place(action.at, off)
  expect(world.step().core.delta).toEqual([])
  world.place(action.at, on)
  expect(world.step().core.delta).toEqual([])
  expect(world.step().core.delta).toEqual([])
  expect(world.step().core.delta).toEqual([{ pos: positions[0], state: sapling }])
})

it("a world with only a continuous bot becomes quiet after the placements and cooldown", () => {
  const world = cold("continuous")
  for (let tick = 1; tick <= 12; tick++) {
    world.step()
    expect(world.isQuiet()).toBe(false)
  }
  world.step()
  expect(world.isQuiet()).toBe(true)
})

it("runs player-action bots after the click at tick zero and after the next tick", () => {
  const pub = compileWith(
    structure("minecraft:dirt"),
    interaction("interval 1", positions, "playerAction"),
  )
  const { events } = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "click"))
  expect(
    events.entryFrame.filter((event) => event.parent === null).map(({ kind }) => kind),
  ).toEqual(["action.begin", "action.end", "bot.use.begin", "bot.use.end"])
  for (const [tick, frame] of [events.entryFrame, events.frames[0]].entries()) {
    const placement = frame.find((event) => event.kind === "bot.use.begin")
    if (!placement) throw new Error("expected bot placement")
    expect(placement).toMatchObject({ tick, phase: "between_ticks", targetPos: positions[tick] })
    expect(childrenOf(frame, placement)[0].kind).toBe("world.write")
  }
})

it("keeps live bots running while placements change the world but their counters repeat", () => {
  const world = cold("interval 1", "minecraft:dirt", { stage: "playerAction" })
  const ctx = { ...world.ctx, gamerules: { randomTickSpeed: 0, doTileDrops: false } }
  const session = new LiveSession(ctx, world.record(), 42)
  for (const pos of positions) {
    expect(session.waiting).toBe(false)
    expect(session.advance().frame.core.delta).toEqual([{ pos, state: sapling }])
  }
  expect(session.waiting).toBe(false)
  session.advance()
  session.advance()
  expect(session.waiting).toBe(true)
  session.click({ id: "click", ...action })
  expect(session.waiting).toBe(false)
})

it("does not count a live click as an extra player-action bot turn", () => {
  const world = cold("interval 2", "minecraft:dirt", { stage: "playerAction" })
  const session = new LiveSession(world.ctx, world.record(), 42)
  session.advance()
  session.click({ id: "click", ...action })
  const tick = session.advance()
  expect(tick.click?.core.delta.map(({ pos }) => pos)).toEqual([action.at])
  expect(tick.frame.core.delta).toEqual([{ pos: positions[0], state: sapling }])
  expect(session.replay(2, 2, false)).toEqual([tick])
})

it("records and restores cooldown as part of checkpoint identity", () => {
  const world = cold("continuous")
  world.step()
  const cooling = world.record()
  world.step()
  const after = world.record()
  expect(checkpointIdentity(cooling)).not.toEqual(checkpointIdentity(after))
  expect(checkpointIdentity(cooling)).toEqual({
    ...checkpointIdentity(after),
    entities: [{ kind: "bot", bot: 0, next: 1, cooldown: 3, done: false, wait: 0 }],
  })
  const restored = World.restore(world.ctx, cooling)
  expect(restored.step().core.delta).toEqual([])
  expect(restored.step().core.delta).toEqual([])
  expect(restored.step().core.delta).toEqual([])
  expect(restored.step().core.delta).toEqual([{ pos: positions[1], state: sapling }])
})

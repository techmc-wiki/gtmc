import { describe, expect, it } from "vite-plus/test"

import { createRuleset, StateTable } from "../src/rules"
import { type BlockTypeDef, Ruleset } from "../src/rules/registry"
import { canonicalJson, type Pos, type TraceEvent } from "../src/wire"
import { type CheckpointRecord, type SimContext, World } from "../src/world/world"

const SOLID = { isAir: false, fullSquare: true, solidBlock: true, instrument: "harp" }

function context(ruleset: Ruleset, min: Pos, max: Pos): SimContext {
  return {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min, max },
    placementOffset: [0, 0, 0],
  }
}

/**
 * The dry updater check from the engine spec: a six-way NC whose west response registers a
 * follow-up update to T and then schedules A; T's response schedules B.
 */
function dryUpdater(registerWhileDraining: boolean) {
  const T: Pos = [0, 0, 3]
  const defs: BlockTypeDef[] = [
    {
      id: "test:trigger",
      material: SOLID,
      action: "lever",
      behavior: {
        onUse(w, pos, state) {
          const type = w.states.typeOf(state)
          if (registerWhileDraining) w.updateNeighborsAlways(pos, type)
          else {
            w.updateNeighbor(T, type, pos)
            w.scheduleBlockTick(pos, type, 5)
          }
          return "CONSUME"
        },
      },
    },
    {
      id: "test:west",
      material: SOLID,
      behavior: {
        neighborUpdate(w, pos, state) {
          w.updateNeighbor(T, w.states.typeOf(state), pos)
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
        },
      },
    },
    {
      id: "test:target",
      material: SOLID,
      behavior: {
        neighborUpdate(w, pos, state) {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 2)
        },
      },
    },
  ]
  const ctx = context(new Ruleset(defs, 0), [-2, -2, -2], [3, 3, 3])
  const world = new World(ctx)
  const core: Pos = [0, 0, 0]
  world.place(core, ctx.states.parse("test:trigger"))
  world.place([-1, 0, 0], ctx.states.parse("test:west"))
  world.place(T, ctx.states.parse("test:target"))
  return world.entry({ id: "go", type: "lever", at: core }).events
}

const label = (e: TraceEvent) =>
  e.kind === "scheduled.enqueue"
    ? `TT+ ${e.item.block}`
    : e.kind === "nc.respond.begin" || e.kind === "nc.respond.end"
      ? `${e.kind} ${e.targetPos}`
      : e.kind

describe("chained neighbor updater", () => {
  it("runs a registration from inside a response after that response returns", () => {
    const events = dryUpdater(true)
    const order = events
      .map(label)
      .filter((l) => l.startsWith("TT+") || l.startsWith("nc.respond") || l === "update.enqueue")
    expect(order.slice(0, 9)).toEqual([
      "update.enqueue", // the six-way group
      "nc.respond.begin -1,0,0",
      "update.enqueue", // west registers the update to T
      "TT+ test:west", // A, before west's response ends
      "nc.respond.end -1,0,0",
      "nc.respond.begin 0,0,3", // the pending update runs before the group resumes
      "TT+ test:target", // B
      "nc.respond.end 0,0,3",
      "nc.respond.begin 1,0,0", // east resumes the six-way group
    ])
    const sixWay = events.find((e) => e.kind === "update.enqueue")!
    const nested = events.filter((e) => e.kind === "update.enqueue")[1]!
    expect(nested.kind === "update.enqueue" && nested.parentEntryId).toEqual([
      sixWay.tick,
      sixWay.seq,
    ])
    expect(nested.kind === "update.enqueue" && nested.directionFrame).toBe("west")
    const westBegin = events.find((e) => e.kind === "nc.respond.begin")!
    const a = events.find((e) => e.kind === "scheduled.enqueue" && e.item.block === "test:west")!
    expect(a.parent).toEqual([westBegin.tick, westBegin.seq])
  })

  it("runs a registration on an idle updater immediately", () => {
    const order = dryUpdater(false)
      .map(label)
      .filter((l) => l.startsWith("TT+"))
    expect(order).toEqual(["TT+ test:target", "TT+ test:trigger"])
  })
})

describe("checkpoint canonicalization", () => {
  const ctx = context(createRuleset(), [4, 65, 5], [5, 65, 5])
  const vector = (shift: number, subTickOrder: number): CheckpointRecord => ({
    domainTag: "litematica-state-v1",
    canonicalizationVersion: 1,
    clockProfile: "relative-v1",
    ruleset: ctx.ruleset.fingerprint,
    bounds: { min: [4, 65, 5], max: [5, 65, 5] },
    placementOffset: [0, 0, 0],
    gameTime: 0,
    cells: [],
    // The spec vector: T=17, item due at 16 → relative -1, plus a uniform shift of both clocks.
    blockTicks: [
      [[4, 65, 5], "minecraft:stone_button", 16 + shift - (17 + shift), 0, subTickOrder],
    ],
    nextSubTickOrder: subTickOrder + 1,
    blockEvents: [],
    tickerActive: [],
    tickerPending: [],
    burnout: [],
  })

  it("encodes the fixed vector byte for byte", () => {
    const text = canonicalJson(World.restore(ctx, vector(0, 42)).record())
    expect(text).toBe(
      '{"blockEvents":[],"blockTicks":[[[4,65,5],"minecraft:stone_button",-1,0,0]],"bounds":{"max":[5,65,5],"min":[4,65,5]},"burnout":[],"canonicalizationVersion":1,"cells":[],"clockProfile":"relative-v1","domainTag":"litematica-state-v1","gameTime":0,"nextSubTickOrder":1,"placementOffset":[0,0,0],"ruleset":"vector","tickerActive":[],"tickerPending":[]}\n'.replace(
        '"vector"',
        JSON.stringify(ctx.ruleset.fingerprint),
      ),
    )
    expect(canonicalJson(World.restore(ctx, vector(100, 99)).record())).toBe(text)
  })

  it("keeps due times relative to the sampling tick", () => {
    const record = vector(0, 0)
    record.blockTicks[0]![2] = 10
    const world = World.restore(ctx, record)
    for (let i = 0; i < 3; i++) world.step()
    expect(world.record().blockTicks[0]![2]).toBe(7)
  })
})

import { describe, expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import { emittedPower } from "../src/rules/redstone"
import { type BlockTypeDef, Ruleset } from "../src/rules/registry"
import { CANONICALIZATION_VERSION, canonicalJson, type Pos, type TraceEvent } from "../src/wire"
import { type CheckpointRecord, type SimContext, World } from "../src/world/world"
import { blueprintOf, expectCode } from "./helpers"

function context(ruleset: Ruleset, min: Pos, max: Pos): SimContext {
  return {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min, max },
    placementOffset: [0, 0, 0],
  }
}

function loadWorld(cells: [Pos, string][]) {
  return coldWorld(
    context(createRuleset(), [2, 63, 2], [13, 69, 13]),
    decodeLitematic(blueprintOf(cells)),
  )
}

/**
 * The dry updater check from the engine spec: a six-way NC whose west response registers a
 * follow-up update to T and then schedules A; T's response schedules B.
 */
function dryUpdater(registerWhileDraining: boolean) {
  const T: Pos = [0, 0, 3]
  const defs: BlockTypeDef[] = [
    {
      id: "minecraft:stone",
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
      id: "minecraft:granite",
      behavior: {
        neighborUpdate(w, pos, state) {
          w.updateNeighbor(T, w.states.typeOf(state), pos)
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
        },
      },
    },
    {
      id: "minecraft:diorite",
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
  world.place(core, ctx.states.parse("minecraft:stone"))
  world.place([-1, 0, 0], ctx.states.parse("minecraft:granite"))
  world.place(T, ctx.states.parse("minecraft:diorite"))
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
      "TT+ minecraft:granite", // A, before west's response ends
      "nc.respond.end -1,0,0",
      "nc.respond.begin 0,0,3", // the pending update runs before the group resumes
      "TT+ minecraft:diorite", // B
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
    const a = events.find(
      (e) => e.kind === "scheduled.enqueue" && e.item.block === "minecraft:granite",
    )!
    expect(a.parent).toEqual([westBegin.tick, westBegin.seq])
  })

  it("runs a registration on an idle updater immediately", () => {
    const order = dryUpdater(false)
      .map(label)
      .filter((l) => l.startsWith("TT+"))
    expect(order).toEqual(["TT+ minecraft:diorite", "TT+ minecraft:stone"])
  })
})

describe("vanilla material predicates", () => {
  it.each([
    ["polished_andesite", 15],
    ["glass", 0],
  ])("lets a lever mount on %s but only relays power through a conductor", (id, power) => {
    const support: Pos = [5, 64, 5]
    const lever: Pos = [5, 65, 5]
    const world = loadWorld([
      [support, `minecraft:${id}`],
      [lever, "minecraft:lever[face=floor,facing=north,powered=false]"],
    ])
    world.entry({ id: "flip", type: "lever", at: lever })
    expect(world.isSideSolidFullSquare(support, "up")).toBe(true)
    expect(emittedPower(world, support, "east")).toBe(power)
  })

  it("rejects a falling block", () => {
    expectCode(() => loadWorld([[[5, 65, 5], "minecraft:sand"]]), "E_UNSUPPORTED_MECHANISM")
  })

  it("admits a dry slab but rejects its waterlogged state", () => {
    const pos: Pos = [5, 65, 5]
    const dry = loadWorld([[pos, "minecraft:stone_slab[type=top,waterlogged=false]"]])
    expect(dry.isSideSolidFullSquare(pos, "up")).toBe(true)
    expectCode(
      () => loadWorld([[pos, "minecraft:stone_slab[type=top,waterlogged=true]"]]),
      "E_UNSUPPORTED_MECHANISM",
    )
  })

  it.each(["redstone_ore", "deepslate_redstone_ore"])("admits %s only while unlit", (id) => {
    const pos: Pos = [5, 65, 5]
    const unlit = `minecraft:${id}[lit=false]`
    const world = loadWorld([[pos, unlit]])
    expect(world.states.get(world.getState(pos)).name).toBe(unlit)
    expectCode(() => loadWorld([[pos, `minecraft:${id}[lit=true]`]]), "E_UNSUPPORTED_MECHANISM")
  })

  it("supports a redstone torch on a vertical end rod but not a horizontal one", () => {
    const torch: [Pos, string] = [[5, 65, 5], "minecraft:redstone_torch[lit=true]"]
    const support: Pos = [5, 64, 5]
    const vertical = loadWorld([[support, "minecraft:end_rod[facing=up]"], torch])
    expect(vertical.isSideSolidFullSquare(support, "up")).toBe(false)
    expect(vertical.sideCoversSmallSquare(support, "up")).toBe(true)
    expectCode(
      () => loadWorld([[support, "minecraft:end_rod[facing=east]"], torch]),
      "E_INITIAL_STATE_INCOMPLETE",
    )
  })
})

describe("checkpoint canonicalization", () => {
  const ctx = context(createRuleset(), [4, 65, 5], [5, 65, 5])
  const vector = (shift: number, subTickOrder: number): CheckpointRecord => ({
    domainTag: "litematica-state-v1",
    canonicalizationVersion: CANONICALIZATION_VERSION,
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
      '{"blockEvents":[],"blockTicks":[[[4,65,5],"minecraft:stone_button",-1,0,0]],"bounds":{"max":[5,65,5],"min":[4,65,5]},"burnout":[],"canonicalizationVersion":2,"cells":[],"clockProfile":"relative-v1","domainTag":"litematica-state-v1","gameTime":0,"nextSubTickOrder":1,"placementOffset":[0,0,0],"ruleset":"vector","tickerActive":[],"tickerPending":[]}\n'.replace(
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

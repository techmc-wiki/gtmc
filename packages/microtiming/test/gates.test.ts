import { describe, expect, it } from "vite-plus/test"

import type { Publication } from "../src/index"
import { createRuleset, StateTable } from "../src/rules"
import { canonicalJson, type Pos, type TraceEvent } from "../src/wire"
import { World } from "../src/world/world"
import { branchFor, compileWith, expectCode, runs, steps, trackOf } from "./helpers"

const STONE = "minecraft:stone"
const lever = (face: string, facing: string) =>
  `minecraft:lever[face=${face},facing=${facing},powered=false]`
const repeater = (powered: boolean) =>
  `minecraft:repeater[delay=2,facing=west,locked=false,powered=${powered}]`
const comparator = (powered: boolean) =>
  `minecraft:comparator[facing=west,mode=compare,powered=${powered}]`
const observer = (facing: string) => `minecraft:observer[facing=${facing},powered=false]`
const toggle = { on: { flip: { to: "on" } } }

const executions = (frame: TraceEvent[]) =>
  frame.filter((e) => e.kind === "tileTick.execute.begin").map((e) => e.targetPos?.join())
const enqueued = (frame: TraceEvent[]) =>
  frame.flatMap((e) =>
    e.kind === "tileTick.enqueue" ? [[e.item.pos.join(), e.item.triggerTick, e.item.priority]] : [],
  )

/** Follows `flip` from the default root `count` times and returns each branch's track. */
function walk(pub: Publication, count: number) {
  let node = pub.manifest.defaultRootNodeId
  return Array.from({ length: count }, () => {
    const branch = branchFor(pub, node, "flip")
    node = branch.targetNodeId
    return trackOf(pub, branch)
  })
}

describe("repeater (TT-01)", () => {
  const L: Pos = [4, 65, 5]
  const R: Pos = [5, 65, 5]
  const cells: [Pos, string][] = [
    [L, lever("floor", "north")],
    [R, repeater(false)],
    [[4, 64, 5], STONE],
    [[5, 64, 5], STONE],
  ]
  const actions = { flip: { type: "lever", at: L } }

  it("turns on four ticks after a rising input and off four ticks after it falls", () => {
    const pub = compileWith(cells, {
      defaultRoot: "off",
      actions,
      nodes: { off: toggle, on: { on: { flip: { to: "off" } } } },
    })
    const [rise, fall] = walk(pub, 2)
    expect(enqueued(rise!.events.entryFrame)).toEqual([["5,65,5", 4, -1]])
    expect(rise!.durationGt).toBe(4)
    expect(rise!.core.frames[3]!.delta).toEqual([{ pos: R, state: repeater(true) }])
    expect(enqueued(fall!.events.entryFrame)).toEqual([["5,65,5", 4, -2]])
    expect(fall!.durationGt).toBe(4)
    expect(fall!.core.frames[3]!.delta).toEqual([{ pos: R, state: repeater(false) }])
  })

  it("notifies the output before the post-placement updates", () => {
    const pub = compileWith(cells, {
      defaultRoot: "off",
      actions,
      nodes: { off: toggle, on: { on: { flip: { to: "off" } } } },
    })
    const frame = walk(pub, 1)[0]!.events.frames[3]!
    const tick = frame.find((e) => e.kind === "tileTick.execute.begin")!
    expect(runs(steps(frame, tick))).toEqual(["W 5,65,5 2", "NC 6,65,5 ×2", "PP 5,65,5 ×6"])
  })

  it("stays on for its full delay after an input shorter than the delay", () => {
    const pub = compileWith(cells, {
      defaultRoot: "off",
      actions,
      nodes: {
        off: { on: { flip: { ticks: 1, to: "armed" } } },
        armed: { on: { flip: { to: "off" } } },
      },
    })
    const [, pulse] = walk(pub, 2)
    expect(enqueued(pulse!.events.entryFrame)).toEqual([])
    expect(pulse!.durationGt).toBe(7)
    expect(pulse!.core.frames[2]!.delta).toEqual([{ pos: R, state: repeater(true) }])
    expect(enqueued(pulse!.events.frames[2]!)).toEqual([["5,65,5", 7, -2]])
    expect(pulse!.core.frames[6]!.delta).toEqual([{ pos: R, state: repeater(false) }])
  })
})

describe("comparator", () => {
  const L: Pos = [4, 65, 8]
  const C: Pos = [5, 65, 8]
  const cells = (powered = false): [Pos, string][] => [
    [L, lever("floor", "north")],
    [C, comparator(powered)],
    [[4, 64, 8], STONE],
    [[5, 64, 8], STONE],
  ]
  const sidecar = {
    defaultRoot: "off",
    actions: { flip: { type: "lever", at: L } },
    nodes: { off: toggle, on: { on: { flip: { to: "off" } } } },
  }
  const entity = (output: number): [Pos, Record<string, number | string>][] => [
    [C, { id: "minecraft:comparator", OutputSignal: output }],
  ]

  it("stores the new signal before writing POWERED, then updates its output", () => {
    const pub = compileWith(cells(), sidecar, entity(0))
    const [rise, fall] = walk(pub, 2)
    expect(enqueued(rise!.events.entryFrame)).toEqual([["5,65,8", 2, 0]])
    expect(rise!.durationGt).toBe(2)
    const frame = rise!.events.frames[1]!
    const tick = frame.find((e) => e.kind === "tileTick.execute.begin")!
    // `onBlockAdded` updates the output, the write's PP follows, then `update` notifies again.
    expect(runs(steps(frame, tick))).toEqual([
      "world.comparatorOutput",
      "W 5,65,8 2",
      "NC 6,65,8 ×2",
      "PP 5,65,8 ×6",
      "NC 6,65,8 ×2",
    ])
    expect(rise!.core.frames[1]!.delta).toEqual([{ pos: C, state: comparator(true) }])
    expect(fall!.durationGt).toBe(2)
  })

  it("needs the OutputSignal of every comparator", () => {
    expectCode(() => compileWith(cells(), sidecar), "E_INITIAL_STATE_INCOMPLETE")
  })

  it("rejects an OutputSignal that its inputs would not produce", () => {
    expectCode(() => compileWith(cells(), sidecar, entity(7)), "E_INITIAL_STATE_INCOMPLETE")
  })
})

describe("observer and torch (TT-06)", () => {
  const I: Pos = [4, 65, 8]
  const O: Pos = [5, 65, 8]
  const T: Pos = [6, 66, 8]
  const pub = compileWith(
    [
      [I, lever("floor", "north")],
      [[4, 64, 8], STONE],
      [O, "minecraft:observer[facing=west,powered=false]"],
      [[6, 65, 8], STONE],
      [T, "minecraft:redstone_torch[lit=true]"],
    ],
    {
      defaultRoot: "off",
      actions: { flip: { type: "lever", at: I } },
      nodes: { off: toggle, on: { on: { flip: { to: "off" } } } },
    },
  )

  it("ends the pulse before the torch samples its support", () => {
    for (const { events, core, durationGt } of walk(pub, 2)) {
      expect(durationGt).toBe(4)
      expect(executions(events.frames[1]!)).toEqual(["5,65,8"])
      expect(executions(events.frames[3]!)).toEqual(["5,65,8", "6,66,8"])
      const all = [events.entryFrame, ...events.frames].flat()
      expect(all.some((e) => e.kind === "world.write" && e.targetPos?.join() === T.join())).toBe(
        false,
      )
      expect(core.frames.flatMap((f) => f.delta).map((c) => c.pos.join())).not.toContain(T.join())
    }
  })
})

describe("torch burnout (TT-04)", () => {
  const L: Pos = [5, 65, 8]
  const T: Pos = [6, 66, 8]
  const cells: [Pos, string][] = [
    [L, `minecraft:lever[face=wall,facing=west,powered=false]`],
    [[6, 65, 8], STONE],
    [T, "minecraft:redstone_torch[lit=true]"],
  ]

  /**
   * Eight on/off cycles of four ticks each; the seventh off edge idles for `stretch` ticks, so the
   * eighth turn-off comes `26 + stretch` ticks after the first one.
   */
  function cycles(stretch: number) {
    const nodes: Record<string, object> = {}
    for (let i = 0; i < 16; i++) {
      const edge: Record<string, unknown> = { to: i === 15 ? "n0" : `n${i + 1}` }
      if (i === 13) edge.ticks = stretch
      if (i === 15) edge.ticks = 100
      nodes[`n${i}`] = { on: { flip: edge } }
    }
    const pub = compileWith(cells, {
      defaultRoot: "n0",
      actions: { flip: { type: "lever", at: L } },
      nodes,
    })
    return walk(pub, 16)
  }
  const burnouts = (track: ReturnType<typeof cycles>[number]) =>
    [track.events.entryFrame, ...track.events.frames]
      .flat()
      .filter((e) => e.kind === "torch.burnout")

  it("burns out on the eighth turn-off within 60 ticks and holds off for 160 ticks", () => {
    const tracks = cycles(34)
    expect(tracks.slice(0, 14).every((t) => burnouts(t).length === 0)).toBe(true)
    const eighth = tracks[14]!
    expect(burnouts(eighth)).toHaveLength(1)
    expect(enqueued(eighth.events.frames[1]!)).toEqual([["6,66,8", 162, 0]])
    expect(eighth.durationGt).toBe(162)
    expect(eighth.core.frames.slice(2).every((f) => f.delta.length === 0)).toBe(true)
  })

  it("forgets the first turn-off once it is 61 ticks old", () => {
    const tracks = cycles(35)
    expect(tracks.every((t) => burnouts(t).length === 0)).toBe(true)
    expect(tracks[14]!.durationGt).toBe(2)
  })

  it("never burns out under redstoneTorchNoBurnout: flipping alternates two states", () => {
    const sidecar = { defaultRoot: "off", actions: { flip: { type: "lever", at: L } }, explore: {} }
    const pub = compileWith(cells, { ...sidecar, rules: { redstoneTorchNoBurnout: true } })
    expect(Object.keys(pub.manifest.branches)).toHaveLength(2)
    const flip = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
    expect(branchFor(pub, flip.targetNodeId, "flip").targetNodeId).toBe(
      pub.manifest.defaultRootNodeId,
    )
  })
})

describe("face-to-face observers with a pending tick (engine reference)", () => {
  const A: Pos = [5, 65, 5]
  const B: Pos = [6, 65, 5]
  const ruleset = createRuleset()
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: { min: [4, 65, 5] as Pos, max: [7, 65, 5] as Pos },
    placementOffset: [0, 0, 0] as Pos,
  }
  // A watches B and B watches A; only A has a tick, due on the first step.
  const world = World.restore(ctx, {
    bounds: ctx.bounds,
    placementOffset: [0, 0, 0],
    gameTime: 0,
    cells: [
      [A, observer("east"), null],
      [B, observer("west"), null],
    ],
    blockTicks: [[A, "minecraft:observer", 1, 0, 0]],
    fluidTicks: [],
    nextSubTickOrder: 1,
    blockEvents: [],
    tickerActive: [],
    tickerPending: [],
    burnout: [],
  })
  const powered = (p: Pos) => ctx.states.prop(world.getState(p), "powered") === "true"
  const ticks: string[] = []
  const pattern: string[] = []
  const records: string[] = []
  for (let t = 1; t <= 13; t++) {
    const frame = world.step()
    ticks.push(executions(frame.events).join(" "))
    pattern.push(`${+powered(A)}${+powered(B)}`)
    records.push(canonicalJson(world.record()))
  }

  it("runs as a six-tick clock in which each observer pulses for two ticks", () => {
    expect(pattern).toEqual([
      "10",
      "10",
      "01",
      "01",
      "00",
      "00",
      "10",
      "10",
      "01",
      "01",
      "00",
      "00",
      "10",
    ])
    // B's tick is registered by A's write, before A schedules its own turn-off.
    expect(ticks).toEqual([
      "5,65,5",
      "",
      "6,65,5 5,65,5",
      "",
      "6,65,5",
      "",
      "5,65,5",
      "",
      "6,65,5 5,65,5",
      "",
      "6,65,5",
      "",
      "5,65,5",
    ])
  })

  it("returns to a byte-identical state every six ticks", () => {
    expect(records[6]).toBe(records[0])
    expect(records[12]).toBe(records[0])
    expect(new Set(records.slice(0, 6)).size).toBe(6)
  })
})

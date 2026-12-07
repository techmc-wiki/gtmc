import { describe, expect, it } from "vite-plus/test"

import type { Pos } from "../src/wire"
import { branchFor, compileWith, expectCode, readTrack, runs, steps, trackOf } from "./helpers"

const STONE = "minecraft:stone"
const lever = (face: string, facing: string, powered = false) =>
  `minecraft:lever[face=${face},facing=${facing},powered=${powered}]`

describe("lever and lamp (USE-02)", () => {
  const L: Pos = [5, 65, 5]
  const lamp: Pos = [5, 65, 6]
  const pub = compileWith(
    [
      [L, lever("wall", "east")],
      [[4, 65, 5], STONE],
      [lamp, "minecraft:redstone_lamp[lit=false]"],
    ],
    {
      defaultRoot: "off",
      actions: { flip: { type: "lever", at: L } },
      nodes: {
        off: { on: { flip: { to: "on" } } },
        on: { on: { flip: { to: "off" } } },
      },
    },
  )
  const off = pub.manifest.defaultRootNodeId
  const turnOn = trackOf(pub, branchFor(pub, off, "flip"))
  const on = branchFor(pub, off, "flip").targetNodeId
  const turnOff = trackOf(pub, branchFor(pub, on, "flip"))

  it("writes, notifies itself, updates shapes, then notifies itself and its support", () => {
    const action = turnOn.events.entryFrame[0]!
    expect(runs(steps(turnOn.events.entryFrame, action))).toEqual([
      "W 5,65,5 3",
      "NC 5,65,5",
      "PP 5,65,5 ×6",
      "NC 5,65,5",
      "NC 4,65,5",
    ])
    expect(turnOn.events.entryFrame.some((e) => e.kind === "scheduled.enqueue")).toBe(false)
  })

  it("lights the lamp at once and darkens it four ticks after power is gone", () => {
    expect(turnOn.durationGt).toBe(0)
    expect(turnOn.core.entryFrame.delta.map((c) => c.state)).toContain(
      "minecraft:redstone_lamp[lit=true]",
    )
    expect(turnOff.durationGt).toBe(4)
    expect(turnOff.core.frames[3]!.delta).toEqual([
      { pos: lamp, state: "minecraft:redstone_lamp[lit=false]" },
    ])
  })

  it("closes the two-root cycle on the cold state", () => {
    expect(branchFor(pub, on, "flip").targetNodeId).toBe(off)
  })
})

describe("note block (USE-03)", () => {
  const N: Pos = [5, 65, 5]
  const L: Pos = [4, 65, 5]
  const pub = compileWith(
    [
      [N, "minecraft:note_block[instrument=harp,note=24,powered=false]"],
      [L, lever("floor", "north")],
      [[4, 64, 5], STONE],
    ],
    {
      defaultRoot: "idle",
      actions: { tune: { type: "note_block", at: N }, flip: { type: "lever", at: L } },
      nodes: {
        idle: { on: { tune: { to: "tuned" }, flip: { to: "played" } } },
        tuned: { stop: true },
        played: { stop: true },
      },
    },
  )
  const idle = pub.manifest.defaultRootNodeId
  const tune = trackOf(pub, branchFor(pub, idle, "tune"))
  const flip = trackOf(pub, branchFor(pub, idle, "flip"))

  it("tunes before queueing the block event, which plays on the next tick", () => {
    const action = tune.events.entryFrame[0]!
    expect(runs(steps(tune.events.entryFrame, action))).toEqual([
      "W 5,65,5 3",
      "NC 5,65,5",
      "PP 5,65,5 ×6",
      "BE+ 5,65,5",
    ])
    expect(tune.durationGt).toBe(1)
    const executed = tune.events.frames[0]!.find((e) => e.kind === "blockEvent.execute.begin")!
    expect(tune.core.frames[0]!.effects).toEqual([
      { type: "noteParticle", pos: N, note: 0, sourceEventId: [1, executed.seq] },
    ])
    expect(tune.core.frames[0]!.delta).toEqual([])
  })

  it("queues the block event before the powered write on a rising edge", () => {
    const response = flip.events.entryFrame.find(
      (e) => e.kind === "nc.respond.begin" && e.targetPos?.join() === N.join(),
    )!
    expect(steps(flip.events.entryFrame, response).slice(0, 2)).toEqual([
      "BE+ 5,65,5",
      "W 5,65,5 3",
    ])
    expect(flip.core.frames[0]!.effects.map((e) => e.note)).toEqual([24])
  })
})

const door = (half: string, kind = "oak") =>
  `minecraft:${kind}_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const gate = (facing: string, open: boolean) =>
  `minecraft:oak_fence_gate[facing=${facing},in_wall=false,open=${open},powered=false]`

describe("doors (USE-04)", () => {
  const lower: Pos = [5, 65, 5]
  const upper: Pos = [5, 66, 5]
  const cells = (kind = "oak"): [Pos, string][] => [
    [lower, door("lower", kind)],
    [upper, door("upper", kind)],
    [[5, 64, 5], STONE],
  ]
  const nodes = {
    shut: { on: { open: { to: "ajar" } } },
    ajar: { on: { open: { to: "shut" } } },
  }

  it("records one track per half that end in the same state", () => {
    const pub = compileWith(cells(), {
      defaultRoot: "shut",
      actions: { open: { type: "door", at: upper } },
      nodes,
    })
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "open")
    if (!("doorTracks" in branch)) throw new Error("expected door tracks")
    for (const [half, first, second] of [
      ["lower", lower, upper],
      ["upper", upper, lower],
    ] as const) {
      const { events } = readTrack(pub, branch.doorTracks[half])
      const action = events.entryFrame[0]!
      expect(action.kind === "action.begin" && action.half).toBe(half)
      expect(action.targetPos).toEqual(first)
      const writes = events.entryFrame.filter((e) => e.kind === "world.write")
      expect(writes.map((e) => [e.targetPos, e.kind === "world.write" && e.flags])).toEqual([
        [first, 10],
        [second, 10],
      ])
      expect(events.entryFrame.some((e) => e.kind === "nc.call")).toBe(false)
    }
  })

  it("records only the declared half", () => {
    const pub = compileWith(cells(), {
      defaultRoot: "shut",
      actions: { open: { type: "door", at: lower, half: "upper" } },
      nodes,
    })
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "open")
    const { events } = trackOf(pub, branch)
    expect(events.entryFrame[0]!.targetPos).toEqual(upper)
  })

  it("refuses doors that cannot be opened by hand", () => {
    const error = expectCode(
      () =>
        compileWith(cells("iron"), {
          defaultRoot: "shut",
          actions: { open: { type: "door", at: lower } },
          nodes,
        }),
      "E_ACTION_TARGET",
    )
    expect(error.details.reason).toBe("cannot_open_by_hand")
  })
})

describe("fence gate (USE-05)", () => {
  const G: Pos = [5, 65, 5]
  it("turns a south-facing gate north when opened and keeps that facing when closed", () => {
    const pub = compileWith([[G, gate("south", false)]], {
      defaultRoot: "shut",
      actions: { use: { type: "fence_gate", at: G } },
      nodes: {
        shut: { on: { use: { to: "ajar" } } },
        ajar: { on: { use: { to: "reshut" } } },
        reshut: { stop: true },
      },
    })
    const ajar = branchFor(pub, pub.manifest.defaultRootNodeId, "use")
    expect(trackOf(pub, ajar).core.entryFrame.delta).toEqual([
      { pos: G, state: gate("north", true) },
    ])
    const reshut = trackOf(pub, branchFor(pub, ajar.targetNodeId, "use"))
    expect(reshut.core.entryFrame.delta).toEqual([{ pos: G, state: gate("north", false) }])
  })

  it("cannot return to the south-facing start", () => {
    expectCode(
      () =>
        compileWith([[G, gate("south", false)]], {
          defaultRoot: "shut",
          actions: { use: { type: "fence_gate", at: G } },
          nodes: { shut: { on: { use: { to: "ajar" } } }, ajar: { on: { use: { to: "shut" } } } },
        }),
      "E_TARGET_STATE_MISMATCH",
    )
  })
})

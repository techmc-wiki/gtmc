import { describe, expect, it } from "vite-plus/test"

import { loadGraph } from "../src/graph/load"
import type { Pos } from "../src/wire"
import {
  BOUNDS,
  blueprintOf,
  branchFor,
  compileWith,
  expectCode,
  readTrack,
  runs,
  steps,
  trackOf,
} from "./helpers"
import { json } from "./litematic"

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
    expect(turnOn.events.entryFrame.some((e) => e.kind === "tileTick.enqueue")).toBe(false)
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
        idle: { on: { tune: { to: "idle" }, flip: { to: "played" } } },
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

const note = (pitch: number) => `minecraft:note_block[instrument=harp,note=${pitch},powered=false]`
const observer = (powered: boolean) => `minecraft:observer[facing=west,powered=${powered}]`
const lampState = (lit: boolean) => `minecraft:redstone_lamp[lit=${lit}]`
const button = (powered: boolean) =>
  `minecraft:stone_button[face=floor,facing=north,powered=${powered}]`

describe("button cutUnpress", () => {
  const at: Pos = [5, 65, 5]
  const lone: [Pos, string][] = [
    [at, button(false)],
    [[5, 64, 5], STONE],
  ]
  const actions = (cutUnpress?: true) => ({ press: { type: "button", at, cutUnpress } })
  const sidecar = (cutUnpress?: true) => ({
    defaultRoot: "cold",
    actions: actions(cutUnpress),
    explore: {},
  })

  function circuit(repeaters: number): [Pos, string][] {
    const cells = [...lone]
    for (let x = 6; x < 6 + repeaters; x++) {
      cells.push(
        [[x, 65, 5], "minecraft:repeater[delay=4,facing=west,locked=false,powered=false]"],
        [[x, 64, 5], STONE],
      )
    }
    cells.push([[6 + repeaters, 65, 5], lampState(false)])
    return cells
  }

  function checkpoint(cutUnpress?: true) {
    const pub = compileWith(circuit(1), {
      defaultRoot: "cold",
      actions: actions(cutUnpress),
      nodes: { cold: { on: { press: { ticks: 1, to: "pressed" } } }, pressed: { stop: true } },
    })
    return branchFor(pub, pub.manifest.defaultRootNodeId, "press").targetNodeId
  }

  it("cuts a lone release in the entry frame and makes another press unavailable", () => {
    const pub = compileWith(lone, sidecar(true))
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    const { events, durationGt } = trackOf(pub, branch)
    expect(branch.end).toBe("quiet")
    expect(durationGt).toBe(0)
    expect(pub.cells.get(branch.targetNodeId)).toContainEqual({ pos: at, state: button(true) })
    expect(pub.manifest.nodes[branch.targetNodeId]).toMatchObject({ stop: true })
    const enqueue = events.entryFrame.find((e) => e.kind === "tileTick.enqueue")
    if (!enqueue || !("track" in branch)) throw new Error("expected a scheduled button release")
    const origin = [enqueue.tick, enqueue.seq]
    expect(events.entryFrame.filter((e) => e.kind === "tileTick.cut")).toMatchObject([
      { item: { triggerTick: 20 }, targetPos: at, parent: null, fromEventId: origin },
    ])
    const view = pub.views.get(branch.track.view.sha256)
    expect(view?.[0]?.roots.filter((node) => node.key === "tileTick.cut")).toMatchObject([
      { params: { dueTick: 20, origin }, effective: true },
    ])
    expect(view?.[0]?.roots.find((node) => node.key === "tileTick.cut")?.failure).toBeUndefined()
    const { graph } = loadGraph({
      blueprint: blueprintOf(lone),
      sidecar: json({ bounds: BOUNDS, ...sidecar(true) }),
    })
    expect(graph.nodes.get(branch.targetNodeId)?.record.blockTicks).toEqual([])
  })

  it("releases at tick 20 when the action does not request a cut", () => {
    const pub = compileWith(lone, sidecar())
    const cold = pub.manifest.defaultRootNodeId
    const branch = branchFor(pub, cold, "press")
    const { core, durationGt } = trackOf(pub, branch)
    expect(durationGt).toBe(20)
    expect(core.frames[19]?.delta).toContainEqual({ pos: at, state: button(false) })
    expect(branch.targetNodeId).toBe(cold)
  })

  it("waits for a repeater and leaves the button pressed and its lamp lit", () => {
    const pub = compileWith(circuit(1), sidecar(true))
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    const { events, durationGt } = trackOf(pub, branch)
    expect(branch.end).toBe("quiet")
    expect(durationGt).toBe(8)
    expect(events.frames[7]?.filter((e) => e.kind === "tileTick.cut")).toMatchObject([
      { item: { triggerTick: 20 } },
    ])
    expect(pub.cells.get(branch.targetNodeId)).toEqual(
      expect.arrayContaining([
        { pos: at, state: button(true) },
        { pos: [7, 65, 5], state: lampState(true) },
      ]),
    )
  })

  it("releases normally when a repeater chain is still pending at tick 20", () => {
    const pub = compileWith(circuit(3), sidecar(true))
    const cold = pub.manifest.defaultRootNodeId
    const branch = branchFor(pub, cold, "press")
    const { core, events } = trackOf(pub, branch)
    expect(core.frames[19]?.delta).toContainEqual({ pos: at, state: button(false) })
    expect(core.frames[23]?.delta).toContainEqual({ pos: [9, 65, 5], state: lampState(true) })
    expect(
      [events.entryFrame, ...events.frames].flat().some((e) => e.kind === "tileTick.cut"),
    ).toBe(false)
    expect(branch.targetNodeId).toBe(cold)
  })

  it("does not put a pending cut in checkpoint identity", () => {
    expect(checkpoint(true)).toBe(checkpoint())
  })
})

describe("note block graph identity", () => {
  const N: Pos = [5, 65, 5]
  const O: Pos = [6, 65, 5]
  const L: Pos = [8, 65, 5]
  const lamp: Pos = [8, 65, 6]

  function build(tuneTarget = "off", pitch = 7) {
    const on = { on: { tune: { to: "still-on" }, flip: { to: "off" } } }
    return compileWith(
      [
        [N, note(pitch)],
        [O, observer(false)],
        [L, lever("floor", "north")],
        [[8, 64, 5], STONE],
        [lamp, lampState(false)],
      ],
      {
        defaultRoot: "off",
        actions: { tune: { type: "note_block", at: N }, flip: { type: "lever", at: L } },
        nodes: {
          off: { on: { tune: { to: tuneTarget }, flip: { to: "on" } } },
          on,
          "still-on": on,
        },
      },
    )
  }

  it("keeps two lamp states while repeated tuning pulses the observer and loops to the same node", () => {
    const pub = build()
    const off = pub.manifest.defaultRootNodeId
    const on = branchFor(pub, off, "flip").targetNodeId
    expect(Object.keys(pub.manifest.nodes)).toHaveLength(2)
    expect(on).not.toBe(off)
    expect(branchFor(pub, on, "flip").targetNodeId).toBe(off)
    for (const root of [off, on]) {
      const tune = branchFor(pub, root, "tune")
      expect(tune.targetNodeId).toBe(root)
      const { core } = trackOf(pub, tune)
      expect(core.entryFrame.delta).toEqual([{ pos: N, state: note(8) }])
      const finalNote = [core.entryFrame, ...core.frames]
        .flatMap(({ delta }) => delta)
        .findLast(({ pos }) => pos.join() === N.join())
      expect(finalNote?.state).toBe(note(8))
      expect(core.frames[0]!.effects.map((e) => e.note)).toEqual([8])
      expect(core.frames[1]!.delta).toContainEqual({ pos: O, state: observer(true) })
      expect(core.frames[3]!.delta).toContainEqual({ pos: O, state: observer(false) })
    }
    expect(pub.cells.get(on)!).toEqual(
      expect.arrayContaining([
        { pos: N, state: note(7) },
        { pos: lamp, state: lampState(true) },
      ]),
    )
    const otherPitch = build("off", 12)
    expect(otherPitch.manifest.defaultRootNodeId).toBe(off)
    expect(branchFor(otherPitch, off, "flip").targetNodeId).toBe(on)
  })

  it("rejects a bound target when the pitch and a simulation state differ", () => {
    const error = expectCode(() => build("on"), "E_TARGET_STATE_MISMATCH")
    expect(error.details.firstDifference).toMatch(/minecraft:lever.*powered=false/)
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
    expect(pub.manifest.blockIndexes["minecraft:oak_door"]).toEqual([lower, upper])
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

const trapdoor = (kind: string, open: boolean, powered = false) =>
  `minecraft:${kind}_trapdoor[facing=north,half=bottom,open=${open},powered=${powered},waterlogged=false]`

describe("trapdoor", () => {
  const T: Pos = [5, 65, 5]
  const toggle = { shut: { on: { use: { to: "ajar" } } }, ajar: { on: { use: { to: "shut" } } } }

  it("toggles open by hand with NOTIFY_LISTENERS only", () => {
    const pub = compileWith([[T, trapdoor("oak", false)]], {
      defaultRoot: "shut",
      actions: { use: { type: "trapdoor", at: T } },
      nodes: toggle,
    })
    const ajar = branchFor(pub, pub.manifest.defaultRootNodeId, "use")
    const { core, events } = trackOf(pub, ajar)
    expect(core.entryFrame.delta).toEqual([{ pos: T, state: trapdoor("oak", true) }])
    const writes = events.entryFrame.filter((e) => e.kind === "world.write")
    expect(writes.map((e) => e.kind === "world.write" && e.flags)).toEqual([2])
    expect(trackOf(pub, branchFor(pub, ajar.targetNodeId, "use")).core.entryFrame.delta).toEqual([
      { pos: T, state: trapdoor("oak", false) },
    ])
  })

  it("opens and closes with redstone power, iron included", () => {
    const L: Pos = [4, 65, 5]
    const pub = compileWith(
      [
        [T, trapdoor("iron", false)],
        [L, lever("floor", "north")],
        [[4, 64, 5], STONE],
      ],
      {
        defaultRoot: "off",
        actions: { flip: { type: "lever", at: L } },
        nodes: { off: { on: { flip: { to: "on" } } }, on: { on: { flip: { to: "off" } } } },
      },
    )
    const on = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
    expect(trackOf(pub, on).core.entryFrame.delta).toContainEqual({
      pos: T,
      state: trapdoor("iron", true, true),
    })
    expect(
      trackOf(pub, branchFor(pub, on.targetNodeId, "flip")).core.entryFrame.delta,
    ).toContainEqual({ pos: T, state: trapdoor("iron", false) })
  })

  it("refuses iron trapdoors by hand", () => {
    const error = expectCode(
      () =>
        compileWith([[T, trapdoor("iron", false)]], {
          defaultRoot: "shut",
          actions: { use: { type: "trapdoor", at: T } },
          nodes: toggle,
        }),
      "E_ACTION_TARGET",
    )
    expect(error.details.reason).toBe("cannot_open_by_hand")
  })

  it("rejects a waterlogged trapdoor that opens", () => {
    expectCode(
      () =>
        compileWith(
          [[T, trapdoor("oak", false).replace("waterlogged=false", "waterlogged=true")]],
          {
            defaultRoot: "shut",
            actions: { use: { type: "trapdoor", at: T } },
            nodes: toggle,
          },
        ),
      "E_UNSUPPORTED_MECHANISM",
    )
  })
})

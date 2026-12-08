import { describe, expect, it } from "vite-plus/test"

import { compile } from "../src/index"
import type { Branch, Pos } from "../src/wire"
import { blueprintOf, BOUNDS, branchFor, expectCode } from "./helpers"
import { json } from "./litematic"

const STONE = "minecraft:stone"
const B: Pos = [5, 65, 5]
const buttonCells: [Pos, string][] = [
  [[5, 64, 5], STONE],
  [B, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
]
const buttonSidecar = {
  defaultRoot: "ready",
  actions: { press: { type: "button", at: B } },
  nodes: { ready: { on: { press: { ticks: 20, to: "ready" } } } },
}
const cutSidecar = {
  ...buttonSidecar,
  nodes: {
    ready: { on: { press: { ticks: 1, to: "ready.press" } } },
    "ready.press": { next: { ticks: 19, to: "ready" } },
  },
}

const leverCells: [Pos, string][] = [
  [B, "minecraft:lever[face=wall,facing=east,powered=false]"],
  [[4, 65, 5], STONE],
]
const leverSidecar = {
  defaultRoot: "off",
  actions: { flip: { type: "lever", at: B } },
  nodes: {
    off: { on: { flip: { to: "on" } } },
    on: { on: { flip: { to: "off" } } },
  },
}

const door = (half: string) =>
  `minecraft:oak_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const upper: Pos = [5, 66, 5]
const doorCells: [Pos, string][] = [
  [B, door("lower")],
  [upper, door("upper")],
  [[5, 64, 5], STONE],
]
const doorSidecar = {
  defaultRoot: "shut",
  actions: { open: { type: "door", at: upper } },
  nodes: {
    shut: { on: { open: { to: "ajar" } } },
    ajar: { on: { open: { to: "shut" } } },
  },
}

function compileWithPresentation(cells: [Pos, string][], sidecar: object, presentation: object) {
  return compile({
    blueprint: blueprintOf(cells),
    sidecar: json({ bounds: BOUNDS, ...sidecar }),
    presentation: json(presentation),
  })
}

function singleTrack(branch: Branch | undefined) {
  if (!branch || !("track" in branch)) throw new Error("expected a single track")
  return branch.track
}

const camera = { yaw: 90, pitch: -10, ticks: 20 }
const buttonWrite = { event: "world.write", block: "minecraft:stone_button", pos: B }
const tickCue = { at: { gameTick: 0 }, camera }
const missedCue = { at: { event: "blockEvent.execute.end", pos: B }, camera }

describe("presentation compilation", () => {
  it("keeps each branch intro and attaches global cues to every matching branch", () => {
    const intro = [{ text: { en: "Flip the lever", zh: "拨动拉杆" } }]
    const pub = compileWithPresentation(leverCells, leverSidecar, {
      intro,
      cues: [{ at: { event: "action.begin", pos: B }, camera }],
      branches: { "off.flip": [tickCue] },
    })
    const off = branchFor(pub, pub.manifest.defaultRootNodeId, "flip")
    const on = branchFor(pub, off.targetNodeId, "flip")
    const actionCue = { tick: 0, event: [0, 0], writes: 0, camera }
    expect(off.additions).toEqual({
      intro,
      presentation: [actionCue, { ...actionCue, event: null }],
    })
    expect(on.additions).toEqual({ intro, presentation: [actionCue] })
  })

  it("resolves nth within the requested game tick and counts only earlier writes at tick start", () => {
    const pub = compileWithPresentation(buttonCells, buttonSidecar, {
      cues: [
        { at: { gameTick: 20, ...buttonWrite, nth: 1 }, camera },
        { at: { gameTick: 20 }, camera },
      ],
    })
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    const track = singleTrack(branch)
    const release = pub.steps
      .get(track.steps.sha256)
      ?.find(
        (step) =>
          step.tick === 20 && step.kind === "world.write" && step.block === buttonWrite.block,
      )
    if (!release) throw new Error("expected the button release event")
    expect(branch.additions?.presentation).toEqual([
      { tick: 20, event: [20, release.seq], writes: 2, camera },
      { tick: 20, event: null, writes: 1, camera },
    ])
  })

  it("scopes a node label to its automatic edge and skips short tracks for global cues", () => {
    const sidecar = {
      ...cutSidecar,
      nodes: {
        ready: { on: { press: { ticks: 1, to: "pressed" } } },
        pressed: cutSidecar.nodes["ready.press"],
      },
    }
    const pub = compileWithPresentation(buttonCells, sidecar, {
      cues: [{ at: { gameTick: 2 }, camera }],
      branches: { pressed: [tickCue] },
    })
    const press = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    const auto = Object.values(pub.manifest.branches).find(
      (edge) => edge.sourceNodeId === press.targetNodeId,
    )
    expect(press.additions).toBeUndefined()
    expect(auto?.additions?.presentation).toEqual([
      { tick: 2, event: null, writes: 0, camera },
      { tick: 0, event: null, writes: 0, camera },
    ])
  })

  it("attaches global and split door cues only to their matching tracks", () => {
    const pub = compileWithPresentation(doorCells, doorSidecar, {
      cues: [{ at: { event: "action.begin", pos: upper }, camera }],
      branches: {
        "shut.open": {
          lower: [tickCue],
          upper: [{ at: { gameTick: 0 }, outline: { pos: upper } }],
        },
        "ajar.open": [tickCue, { at: { event: "action.begin", pos: B }, camera }],
      },
    })
    const shut = branchFor(pub, pub.manifest.defaultRootNodeId, "open")
    const ajar = branchFor(pub, shut.targetNodeId, "open")
    if (!("doorTracks" in shut) || !("doorTracks" in ajar)) throw new Error("expected door tracks")
    const actionCue = { tick: 0, event: [0, 0], writes: 0, camera }
    expect(shut.additions?.presentation).toEqual([
      { ...actionCue, half: "upper" },
      { ...actionCue, event: null, half: "lower" },
      { tick: 0, event: null, writes: 0, half: "upper", outline: { pos: upper } },
    ])
    expect(ajar.additions?.presentation).toEqual([
      { ...actionCue, half: "upper" },
      { ...actionCue, event: null, half: "lower" },
      { ...actionCue, event: null, half: "upper" },
      { ...actionCue, half: "lower" },
    ])
  })

  it.each([
    [{ cues: [tickCue, missedCue] }, "/cues/1/at"],
    [{ cues: [{ at: buttonWrite, camera }] }, "/cues/0/at"],
    [{ cues: [{ at: { ...buttonWrite, nth: 3 }, camera }] }, "/cues/0/at"],
    [{ cues: [{ at: { gameTick: 21 }, camera }] }, "/cues/0/at"],
    [{ branches: { "bad~/key": [tickCue] } }, "/branches/bad~0~1key"],
    [{ branches: { "ready.press": { upper: [tickCue] } } }, "/branches/ready.press"],
    [{ branches: { "ready.press": [missedCue] } }, "/branches/ready.press/0/at"],
    [
      { branches: { "ready.press": [{ at: { gameTick: 21 }, camera }] } },
      "/branches/ready.press/0/at",
    ],
  ])("reports the exact anchor pointer for %j", (value, pointer) => {
    const error = expectCode(
      () => compileWithPresentation(buttonCells, buttonSidecar, value),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.pointer).toBe(pointer)
  })

  it("rejects a scoped key that names both a root and an automatic edge", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(buttonCells, cutSidecar, {
          branches: { "ready.press": [tickCue] },
        }),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.message).toContain("ambiguous branch key")
    expect(error.details.pointer).toBe("/branches/ready.press")
  })

  it("does not borrow a match from the other door half for a split cue", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(doorCells, doorSidecar, {
          branches: { "shut.open": { upper: [{ at: { event: "action.begin", pos: B }, camera }] } },
        }),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.pointer).toBe("/branches/shut.open/upper/0/at")
  })

  it("reports an out-of-bounds outline at its pointer", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(buttonCells, buttonSidecar, {
          cues: [{ at: { gameTick: 0 }, outline: { pos: [100, 65, 5] } }],
        }),
      "E_PRESENTATION_BOUNDS",
    )
    expect(error.details.pointer).toBe("/cues/0/outline/pos")
    expect(error.details.bounds).toEqual(BOUNDS)
  })
})

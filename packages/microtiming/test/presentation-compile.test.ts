import { describe, expect, it } from "vite-plus/test"

import { compile, type Publication } from "../src/index"
import type { Pos } from "../src/wire"
import { blueprintOf, BOUNDS, branchFor, expectCode } from "./helpers"
import { json } from "./litematic"

const STONE = "minecraft:stone"
const BUTTON = "minecraft:stone_button[face=floor,facing=north,powered=false]"
const B: Pos = [5, 65, 5]

/** USE-01: a floor stone button on stone that presses and releases in one 20-tick run. */
const buttonCells: [Pos, string][] = [
  [[5, 64, 5], STONE],
  [B, BUTTON],
]
const buttonSidecar = {
  defaultRoot: "ready",
  actions: { press: { type: "button", at: B } },
  nodes: { ready: { on: { press: { ticks: 20, to: "ready" } } } },
}

const L: Pos = [5, 65, 5]
const lever = "minecraft:lever[face=wall,facing=east,powered=false]"
const leverCells: [Pos, string][] = [
  [L, lever],
  [[4, 65, 5], STONE],
  [[5, 65, 6], "minecraft:redstone_lamp[lit=false]"],
]
const leverSidecar = {
  defaultRoot: "off",
  actions: { flip: { type: "lever", at: L } },
  nodes: {
    off: { on: { flip: { to: "on" } } },
    on: { on: { flip: { to: "off" } } },
  },
}

const door = (half: string) =>
  `minecraft:oak_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const lower: Pos = [5, 65, 5]
const upper: Pos = [5, 66, 5]
const doorCells: [Pos, string][] = [
  [lower, door("lower")],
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

function compileWithPresentation(
  cells: [Pos, string][],
  sidecar: object,
  presentation: object,
): Publication {
  return compile({
    blueprint: blueprintOf(cells),
    sidecar: json({ bounds: BOUNDS, ...sidecar }),
    presentation: json(presentation),
  })
}

const camera = { yaw: 90, pitch: -10, ticks: 20 }

describe("presentation compilation", () => {
  it("resolves a unique cue to its step's cumulative writes and copies the intro", () => {
    const pub = compileWithPresentation(buttonCells, buttonSidecar, {
      intro: [{ camera: { yaw: 45, pitch: 0, ticks: 10 } }],
      cues: [
        {
          at: { kind: "world.write", block: "minecraft:stone_button", pos: B, nth: 1 },
          camera,
        },
      ],
    })
    const [branch] = Object.values(pub.manifest.branches)
    if (!("track" in branch!)) throw new Error("expected a single track")
    const runSteps = pub.steps.get(branch!.track.steps.sha256)!
    const anchored = runSteps.find(
      (step) => step.kind === "world.write" && step.pos?.join() === B.join(),
    )!
    expect(anchored.writes).toBe(1)
    expect(branch!.additions).toEqual({
      intro: [{ camera: { yaw: 45, pitch: 0, ticks: 10 } }],
      presentation: [{ writes: 1, camera }],
    })
  })

  it("copies the intro to every branch when there are no cues", () => {
    const pub = compileWithPresentation(leverCells, leverSidecar, {
      intro: [{ text: { en: "Watch the lamp", zh: "观察红石灯" } }],
    })
    const branches = Object.values(pub.manifest.branches)
    expect(branches).toHaveLength(2)
    for (const branch of branches) {
      expect(branch.additions).toEqual({
        intro: [{ text: { en: "Watch the lamp", zh: "观察红石灯" } }],
        presentation: [],
      })
    }
  })

  it("fails a cue that matches no step in any branch", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(buttonCells, buttonSidecar, {
          cues: [
            {
              at: { kind: "blockEvent.execute.end", block: "minecraft:piston", pos: [3, 65, 5] },
              camera,
            },
          ],
        }),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.matches).toBe(0)
    expect(error.details.pos).toEqual([3, 65, 5])
  })

  it("fails an ambiguous anchor that has no nth", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(buttonCells, buttonSidecar, {
          cues: [
            {
              at: { kind: "world.write", block: "minecraft:stone_button", pos: B },
              camera,
            },
          ],
        }),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.matches).toBe(2)
  })

  it("fails an outline outside the schematic bounds", () => {
    const error = expectCode(
      () =>
        compileWithPresentation(buttonCells, buttonSidecar, {
          cues: [
            {
              at: { kind: "world.write", block: "minecraft:stone_button", pos: B, nth: 1 },
              outline: { pos: [100, 65, 5], color: "input" },
            },
          ],
        }),
      "E_PRESENTATION_BOUNDS",
    )
    expect(error.details.pos).toEqual([100, 65, 5])
    expect(error.details.bounds).toEqual(BOUNDS)
  })

  it("resolves a door cue against the half that contains it", () => {
    const pub = compileWithPresentation(doorCells, doorSidecar, {
      cues: [
        {
          at: { kind: "action.begin", block: "minecraft:oak_door", pos: lower },
          text: { en: "Lower half", zh: "下半扇" },
          ticks: 10,
        },
        {
          at: { kind: "action.begin", block: "minecraft:oak_door", pos: upper },
          text: { en: "Upper half", zh: "上半扇" },
          ticks: 10,
        },
      ],
    })
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "open")
    if (!("doorTracks" in branch)) throw new Error("expected door tracks")
    const presentation = branch.additions!.presentation
    // One entry per authored cue: the lower and upper action starts live in one half each.
    expect(presentation).toHaveLength(2)
    expect(presentation.map((entry) => entry.writes)).toEqual([0, 0])
    expect(presentation.map((entry) => "text" in entry && entry.text.en)).toEqual([
      "Lower half",
      "Upper half",
    ])
    expect(branch.additions!.intro).toEqual([])
  })
})

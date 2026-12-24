import { addAction, type Config, removeAction, updateAction } from "@gtmc/microtiming/edit"
import { parseSidecar } from "@gtmc/microtiming/live"
import { describe, expect, it } from "vite-plus/test"

import {
  actionOn,
  applyMode,
  clickableAt,
  clickableType,
  entryChanged,
  exploredActions,
  freeActionName,
  invalidAt,
  lostSettings,
  modeLeftovers,
  type NumberPointer,
  NUMBERS,
  panelOf,
  randomnessOf,
  rangeBetween,
  rangeProblem,
  readWhole,
  removalEffects,
  runMode,
  setExplored,
  setRandomness,
  SWITCHES,
  writeRange,
  writeSetting,
} from "./editor-config"

const lever = { type: "lever", at: [0, 1, 0] }

function file(extra: Config = {}): Config {
  return {
    bounds: { min: [0, 0, 0], max: [4, 4, 4] },
    defaultRoot: "cold",
    actions: { a: lever, b: { ...lever, at: [1, 1, 0] } },
    explore: {},
    ...extra,
  }
}

function edited(config: Config, change: (draft: Config) => void): Config {
  const draft = structuredClone(config)
  change(draft)
  return draft
}

const parse = (config: Config) => parseSidecar(new TextEncoder().encode(JSON.stringify(config)))

describe("panelOf", () => {
  it.each([
    ["/actions/door-1/at/0", "actions"],
    ["/bots/planter/use", "bots"],
    ["/mode", "run"],
    ["/defaultRoot", "run"],
    ["/randomSamples", "run"],
    ["/explore/actions/2", "run"],
    ["/rules/hopperCounters", "rules"],
    ["/gamerules/randomTickSpeed", "rules"],
    ["/lightLevel", "rules"],
    ["/bounds", "range"],
    ["/placementOffset/1", "range"],
    ["/nodes/cold/on/a", null],
    ["/colour", null],
    ["/constructor", null],
    ["", null],
  ])("%s belongs to %s", (pointer, panel) => {
    expect(panelOf(pointer)).toBe(panel)
  })
})

it("matches a failing field to itself and to what contains it", () => {
  const invalid = { pointer: "/actions/door-1/at/0", message: "wrong" }
  expect(invalidAt(invalid, "/actions/door-1/at/0")).toBe("wrong")
  expect(invalidAt(invalid, "/actions/door-1")).toBe("wrong")
  expect(invalidAt(invalid, "/actions/door")).toBeUndefined()
  expect(invalidAt(undefined, "/actions")).toBeUndefined()
})

describe("single settings", () => {
  it("leaves no key for a default and no group without settings", () => {
    const on = edited(file(), (draft) => {
      writeSetting(draft, "/rules/hopperCounters", true)
      writeSetting(draft, "/gamerules/randomTickSpeed", 0)
      writeSetting(draft, "/lightLevel", 7)
    })
    expect(on).toEqual(
      file({ rules: { hopperCounters: true }, gamerules: { randomTickSpeed: 0 }, lightLevel: 7 }),
    )
    const off = edited(on, (draft) => {
      writeSetting(draft, "/rules/hopperCounters", false)
      writeSetting(draft, "/gamerules/randomTickSpeed", 3)
      writeSetting(draft, "/lightLevel", 15)
    })
    expect(off).toEqual(file())
  })

  it("keeps unknown fields beside the one it removes", () => {
    const before = file({ rules: { hopperCounters: true, future: 1 }, note: "mine" })
    const after = edited(before, (draft) => writeSetting(draft, "/rules/hopperCounters", false))
    expect(after).toEqual(file({ rules: { future: 1 }, note: "mine" }))
  })

  it("agrees with the simulator on names and limits", () => {
    for (const pointer of SWITCHES) {
      parse(edited(file(), (draft) => writeSetting(draft, pointer, true)))
    }
    const { "/explore/seeds": seeds, "/seed": seed, ...graph } = NUMBERS
    const cases = [
      ...Object.entries(graph).map(
        ([pointer, limits]) =>
          [
            limits,
            (value: number) =>
              edited(file(), (draft) => writeSetting(draft, pointer as NumberPointer, value)),
          ] as const,
      ),
      [
        seeds,
        (value: number) => edited(file(), (draft) => setRandomness(draft, "seeds", value)),
      ] as const,
      [
        seed,
        (value: number) =>
          edited(file(), (draft) => {
            applyMode(draft, "live")
            writeSetting(draft, "/seed", value)
          }),
      ] as const,
    ]
    for (const [{ min, max }, written] of cases) {
      parse(written(min))
      parse(written(max))
      expect(() => parse(written(min - 1))).toThrow()
      expect(() => parse(written(max + 1))).toThrow()
    }
  })

  it.each([
    ["7", 7],
    [" 15 ", 15],
    ["-1", undefined],
    ["16", undefined],
    ["1.5", undefined],
    ["1e1", undefined],
    ["", undefined],
  ])("reads the typed number %j as %s", (text, value) => {
    expect(readWhole(text, NUMBERS["/lightLevel"])).toBe(value)
  })
})

describe("explored actions", () => {
  it("leaves no list when every action is explored", () => {
    const some = edited(file(), (draft) => setExplored(draft, "a", false))
    expect(some.explore).toEqual({ actions: ["b"] })
    expect(edited(some, (draft) => setExplored(draft, "a", true)).explore).toEqual({})
  })

  it("shows and removes entries that name no action", () => {
    const config = file({ explore: { actions: ["a", "gone", 5, "b"] } })
    expect(exploredActions(config).filter(({ declared }) => !declared)).toEqual([
      { name: "gone", declared: false, explored: true },
      { name: 5, declared: false, explored: true },
    ])
    const one = edited(config, (draft) => setExplored(draft, "gone", false))
    expect(one.explore).toEqual({ actions: ["a", 5, "b"] })
    expect(edited(one, (draft) => setExplored(draft, 5, false)).explore).toEqual({})
  })
})

describe("randomness", () => {
  it.each<[Config]>([
    [{ randomSamples: 2, explore: { seeds: 2 } }],
    [{ explore: { seeds: 2, enumerate: true } }],
    [{ explore: { enumerate: false } }],
  ])("does not pick a side in %j, and choosing one repairs it", (extra) => {
    const config = file(extra)
    expect(randomnessOf(config)).toBeUndefined()
    for (const kind of ["seeds", "samples"] as const) {
      const after = edited(config, (draft) => setRandomness(draft, kind, 3))
      expect(randomnessOf(after)).toBe(kind)
      parse(after)
    }
  })

  it("keeps either seeds or samples", () => {
    const samples = file({ randomSamples: 8, explore: { enumerate: true, actions: ["a"] } })
    const seeds = edited(samples, (draft) => setRandomness(draft, "seeds", 2))
    expect(seeds).toEqual(file({ explore: { actions: ["a"], seeds: 2 } }))
    expect(randomnessOf(seeds)).toBe("seeds")
    parse(seeds)
    const back = edited(seeds, (draft) => setRandomness(draft, "samples", 8))
    expect(back).toEqual(file({ randomSamples: 8, explore: { actions: ["a"] } }))
    parse(back)
    expect(edited(back, (draft) => setRandomness(draft, "samples", 4))).toEqual(
      file({ explore: { actions: ["a"] } }),
    )
  })
})

describe("mode", () => {
  const nodes = { cold: { on: { a: { to: "end" } } }, end: { stop: true } }

  it("lists only settings the reader would miss", () => {
    expect(lostSettings(file(), "live")).toEqual([])
    expect(lostSettings(file({ explore: { enumerate: true } }), "live")).toEqual([])
    expect(
      lostSettings(file({ explore: { actions: ["a"], seeds: 2 }, randomSamples: 3 }), "live"),
    ).toEqual(["/explore/actions", "/explore/seeds", "/randomSamples"])
    const { explore: _, ...manual } = file({ nodes })
    expect(lostSettings(manual, "explore")).toEqual(["/nodes"])
  })

  it("starts exploring from a live file without a starting state", () => {
    const { bounds } = file()
    const after = edited({ bounds, mode: "live", actions: { a: lever }, seed: 4 }, (draft) =>
      applyMode(draft, "explore"),
    )
    expect(parse(after).mode).toBe("graph")
    expect(after.defaultRoot).toBe("cold")
  })

  it.each<[string, Config, string[]]>([
    ["no exploration", { bounds: file().bounds, defaultRoot: "cold", actions: { a: lever } }, []],
    ["no starting state", { bounds: file().bounds, actions: { a: lever }, explore: {} }, []],
    ["a leftover seed", file({ seed: 4 }), ["/seed"]],
    ["a flow and exploration", file({ nodes }), ["/explore"]],
    ["exploration in a live file", file({ mode: "live" }), ["/explore"]],
  ])("repairs a file with %s", (_name, config, leftovers) => {
    expect(() => parse(config)).toThrow()
    expect(modeLeftovers(config)).toEqual(leftovers)
    const after = edited(config, (draft) => applyMode(draft, runMode(config)!))
    expect(modeLeftovers(after)).toBeNull()
    parse(after)
  })

  it("does not take an unknown mode for a known one", () => {
    expect(runMode(file({ mode: "fast" }))).toBeUndefined()
    expect(runMode(file({ mode: "graph" }))).toBe("explore")
  })
})

describe("actions", () => {
  it("takes the first free name for a type", () => {
    const actions = { "fence-gate-1": lever, "fence-gate-3": lever, "door-1": lever }
    expect(freeActionName(file({ actions }), "fence_gate")).toBe("fence-gate-2")
    expect(freeActionName({}, "lever")).toBe("lever-1")
  })

  it("finds a door by either half", () => {
    const door = { type: "door", at: [2, 1, 2] } as const
    const block = { ...door, at: [...door.at] as [number, number, number] }
    expect(clickableAt([block], [2, 2, 2])).toBe(block)
    expect(clickableAt([block], [2, 3, 2])).toBeUndefined()
    const upper = file({ actions: { exit: { type: "door", at: [2, 2, 2], half: "upper" } } })
    expect(actionOn(upper, block)).toBe("exit")
    expect(actionOn(upper, block, "exit")).toBeUndefined()
    expect(actionOn(upper, { type: "lever", at: [2, 1, 2] })).toBeUndefined()
  })

  it.each([
    ["minecraft:iron_door[facing=east,half=lower]", "door"],
    ["minecraft:iron_trapdoor", "trapdoor"],
    ["minecraft:oak_fence_gate[open=false]", "fence_gate"],
    ["minecraft:note_block", "note_block"],
    ["minecraft:stone", undefined],
  ])("names the type of %s", (state, type) => {
    expect(clickableType(state)).toBe(type)
  })

  it("notices when undo or redo changes the entry of an open form", () => {
    const opened = file()
    const entry = (opened.actions as Config).a
    const changed = (change: (draft: Config) => void) =>
      entryChanged(edited(opened, change), "a", entry)
    expect(changed((draft) => addAction(draft, "c", { type: "lever", at: [3, 1, 0] }))).toBe(false)
    expect(
      changed((draft) => updateAction(draft, "a", "a", { type: "lever", at: [3, 1, 0] })),
    ).toBe(true)
    expect(
      changed((draft) => updateAction(draft, "a", "z", { type: "lever", at: [0, 1, 0] })),
    ).toBe(true)
    expect(changed((draft) => removeAction(draft, "a"))).toBe(true)
  })

  it("lists the flow steps an action takes with it", () => {
    const { explore: _, ...base } = file()
    const flow = {
      ...base,
      nodes: {
        cold: { on: { a: { to: "open" }, b: { to: "cold" } } },
        open: { on: { a: { to: "cold" } } },
      },
    }
    expect(removalEffects(flow, "a")).toEqual({
      steps: [
        { from: "cold", to: "open" },
        { from: "open", to: "cold" },
      ],
      endsFlow: false,
    })
    const single = { ...base, nodes: { cold: { on: { a: { to: "cold" } } } } }
    expect(removalEffects(single, "a").endsFlow).toBe(true)
    expect(single.nodes.cold.on.a).toEqual({ to: "cold" })
    expect(removalEffects(file(), "a")).toEqual({ steps: [], endsFlow: false })
  })
})

describe("range", () => {
  it("orders corners and leaves untouched parts of the file alone", () => {
    const range = rangeBetween([4, 0, 2], [0, 3, 1])
    expect(range).toEqual({ min: [0, 0, 1], max: [4, 3, 2] })
    const before = file({ bounds: { min: [9, 9, 9], future: 1 }, placementOffset: [0, 0, 0] })
    expect(edited(before, (draft) => writeRange(draft, range, [0, 0, 0]))).toEqual(
      file({ bounds: { ...range, future: 1 }, placementOffset: [0, 0, 0] }),
    )
  })

  it("leaves no key for an offset of zero", () => {
    const range = rangeBetween([0, 0, 0], [4, 4, 4])
    const moved = edited(file(), (draft) => writeRange(draft, range, [0, 5, 0]))
    expect(moved).toEqual(file({ placementOffset: [0, 5, 0] }))
    expect(edited(moved, (draft) => writeRange(draft, range, [0, 0, 0]))).toEqual(file())
  })

  it.each<[[number, number, number], [number, number, number], [number, number, number], unknown]>([
    [[0, -64, 0], [0, 319, 0], [0, 0, 0], undefined],
    [[0, -65, 0], [0, 0, 0], [0, 0, 0], "height"],
    [[0, -65, 0], [0, 0, 0], [0, 1, 0], undefined],
    [[0, 0, 0], [0, 319, 0], [0, 1, 0], "height"],
    [[0, 0, 0], [0, 0, 29_999_999], [0, 0, 1], "border"],
    [[0, 0, 0], [127, 63, 127], [0, 0, 0], undefined],
    [[0, 0, 0], [127, 64, 127], [0, 0, 0], "size"],
  ])("agrees with the simulator on the range %j to %j moved by %j", (min, max, offset, problem) => {
    const range = { min, max }
    expect(rangeProblem(range, offset)).toBe(problem)
    const written = edited(file({ actions: {} }), (draft) => writeRange(draft, range, offset))
    if (problem === undefined) parse(written)
    else expect(() => parse(written)).toThrow()
  })
})

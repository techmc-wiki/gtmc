import { addAction, type Config, removeAction, updateAction } from "@gtmc/microtiming/edit"
import { createRuleset, parseSidecar, resolveBots, StateTable } from "@gtmc/microtiming/live"
import { describe, expect, it } from "vite-plus/test"

import {
  BOT_BLOCKS,
  BOT_STAGES,
  type BotFields,
  type BotUse,
  actionOn,
  applyMode,
  clickableAt,
  clickableType,
  entryChanged,
  exploredActions,
  freeActionName,
  writeBot,
  removeBot,
  readUse,
  readBot,
  propertiesOf,
  isOutside,
  isBlockState,
  freeBotName,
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
  rivalOf,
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
  it("replaces a starting state that only a live file accepts", () => {
    const { explore: _, ...base } = file({ mode: "live", defaultRoot: "Start Here" })
    parse(base)
    const after = edited(base, (draft) => applyMode(draft, "explore"))
    expect(after.defaultRoot).toBe("cold")
    parse(after)
  })

  it.each<[string, Config, string[]]>([
    ["no exploration", { bounds: file().bounds, defaultRoot: "cold", actions: { a: lever } }, []],
    ["no starting state", { bounds: file().bounds, actions: { a: lever }, explore: {} }, []],
    ["a malformed starting state", file({ defaultRoot: "Start Here" }), []],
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
    expect(actionOn(upper, { type: "lever", at: [2, 1, 2] })).toBeUndefined()
  })

  it("finds a rival only among actions that wait for a click together", () => {
    const actions = { on: lever, off: lever, other: { ...lever, at: [1, 1, 0] } }
    const block = { type: "lever", at: [0, 1, 0] } as const
    const target = { ...block, at: [...block.at] as [number, number, number] }
    const { explore: _, ...base } = file({ actions })
    const separate = {
      ...base,
      nodes: {
        cold: { on: { on: { to: "lit" }, other: { to: "cold" } } },
        lit: { on: { off: { to: "cold" } } },
      },
    }
    parse(separate)
    expect(rivalOf(separate, [], target, "on")).toBeUndefined()
    expect(rivalOf(separate, [], target, "other")).toBe("on")
    expect(rivalOf(separate, [], target)).toBeUndefined()
    expect(rivalOf(file({ actions }), [], target, "on")).toBe("off")
    expect(rivalOf(file({ actions }), [], target)).toBe("on")
    const some = file({ actions, explore: { actions: ["on", "other"] } })
    expect(rivalOf(some, [], target, "on")).toBeUndefined()
    expect(rivalOf(some, [], target, "other")).toBe("on")
  })

  it("tells the halves of a door apart, whichever block the file names", () => {
    const at: [number, number, number] = [2, 1, 2]
    const door = { type: "door", at } as const
    const config = file({ actions: { top: { type: "door", at: [2, 2, 2], half: "upper" } } })
    expect(rivalOf(config, [door], { ...door, half: "lower" })).toBeUndefined()
    expect(rivalOf(config, [door], { ...door, half: "upper" })).toBe("top")
    expect(rivalOf(config, [door], door)).toBe("top")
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
      entryChanged(edited(opened, change), "actions", "a", entry)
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
      unreachable: ["open"],
      endsFlow: false,
    })
    const single = { ...base, nodes: { cold: { on: { a: { to: "cold" } } } } }
    expect(removalEffects(single, "a").endsFlow).toBe(true)
    expect(single.nodes.cold.on.a).toEqual({ to: "cold" })
    expect(removalEffects(file(), "a")).toEqual({ steps: [], unreachable: [], endsFlow: false })
    const branches = {
      ...base,
      nodes: {
        cold: { on: { a: { to: "left" }, b: { to: "right" } } },
        left: { stop: true },
        right: { stop: true },
      },
    }
    expect(removalEffects(branches, "a")).toEqual({
      steps: [{ from: "cold", to: "left" }],
      unreachable: ["left"],
      endsFlow: false,
    })
  })
})

const botsOf = (config: Config) => config.bots as Record<string, Config>

describe("bots", () => {
  const planter: BotFields = {
    block: BOT_BLOCKS.oak_sapling,
    at: [[1, 1, 1]],
    use: { kind: "continuous" },
    stage: "entity",
    when: [],
    delay: 0,
  }
  const add = (config: Config, name: string, fields: Partial<BotFields> = {}) =>
    edited(config, (draft) => writeBot(draft, undefined, name, { ...planter, ...fields }))

  it("writes only what is not a default", () => {
    expect(add(file(), "bot-1").bots).toEqual({
      "bot-1": {
        use: "continuous",
        place: { block: "minecraft:oak_sapling[stage=0]", at: [[1, 1, 1]] },
      },
    })
  })

  it("writes every choice in a form the simulator accepts and this page reads back", () => {
    const ruleset = createRuleset()
    const states = new StateTable(ruleset)
    const uses: BotUse[] = [
      { kind: "once" },
      { kind: "continuous" },
      { kind: "interval", ticks: 1 },
      { kind: "interval", ticks: 72_000 },
    ]
    const when = [{ at: [0, 1, 0] as [number, number, number], props: { powered: "true" } }]
    const choices: Partial<BotFields>[] = [
      ...Object.values(BOT_BLOCKS).map((block) => ({ block })),
      ...uses.map((use) => ({ use })),
      ...BOT_STAGES.map((stage) => ({ stage })),
      { when },
      { delay: 72_000 },
      { at: Array.from({ length: 64 }, (_, i) => [i % 4, i >> 4, (i >> 2) % 4]) },
    ]
    for (const choice of choices) {
      const config = add(file(), "bot-1", choice)
      expect(resolveBots({ ruleset, states }, parse(config).bots)).toHaveLength(1)
      const { fields, faults } = readBot(botsOf(config)["bot-1"]!)
      expect(faults).toEqual([])
      expect(fields).toMatchObject({ ...planter, ...choice })
    }
  })

  it.each(["interval 0", "interval 72001", "interval x", "interval 1\n", "hold", 5, undefined])(
    "does not read %j as a frequency",
    (use) => expect(readUse(use)).toBeNull(),
  )

  it("finds a fault wherever the simulator refuses the bot", () => {
    const at = [0, 1, 0]
    const good = { use: "once", place: { block: "minecraft:snow", at: [at] } }
    const variants: [Config, string[]][] = [
      [{}, []],
      [{ use: "hold" }, ["use"]],
      [{ stage: "world" }, ["stage"]],
      [{ place: 3 }, ["block", "at"]],
      [{ place: { block: "minecraft:snow", at: [] } }, ["at"]],
      [{ place: { block: "minecraft:snow", at: [at, [1, 2]] } }, ["at"]],
      [{ when: [] }, ["when"]],
      [{ when: [{ at, props: {} }] }, ["when"]],
      [{ when: [{ at, props: { powered: true } }] }, ["when"]],
      [{ when: [{ at: "x", props: { powered: "true" } }] }, ["when"]],
      [{ delay: "600" }, ["delay"]],
      [{ delay: 72_001 }, ["delay"]],
    ]
    for (const [variant, fields] of variants) {
      const bot = { ...good, ...variant }
      expect(readBot(bot).faults.map(({ field }) => field)).toEqual(fields)
      const read = () => parse(file({ bots: { a: bot } }))
      if (fields.length) expect(read).toThrow()
      else read()
    }
  })

  it("keeps order, unknown fields and explicit defaults when a bot is changed or renamed", () => {
    const bot = {
      note: 1,
      stage: "entity",
      delay: 0,
      place: { at: [[1, 1, 1]], block: "minecraft:oak_sapling[stage=1]", future: 2 },
      when: [{ props: { lit: "true" }, at: [2, 1, 2], future: 3 }],
      use: "interval 007",
    }
    const config = file({ bots: { first: bot, second: bot, third: bot } })
    const { fields } = readBot(bot)
    const same = { ...fields, use: fields.use!, stage: fields.stage!, delay: fields.delay! }
    const write = (name: string, change: Partial<BotFields>) =>
      edited(config, (draft) => writeBot(draft, "second", name, { ...same, ...change }))
    expect(JSON.stringify(write("second", {}))).toBe(JSON.stringify(config))
    const renamed = write("middle", { delay: 5 })
    expect(Object.keys(botsOf(renamed))).toEqual(["first", "middle", "third"])
    expect(botsOf(renamed).middle).toEqual({ ...bot, delay: 5 })
    expect(Object.keys(botsOf(add(config, "a-new-one")))).toEqual([
      "first",
      "second",
      "third",
      "a-new-one",
    ])
    expect(() => write("third", {})).toThrow("actionExists")
    expect(() => write("No", {})).toThrow("invalidActionId")
  })

  it("replaces faulty values and drops what returns to its default", () => {
    const bot = {
      use: 3,
      place: { block: 1, at: [[1, 1, 1], "x"] },
      stage: "playerAction",
      delay: 9,
      when: [{ at: [0, 1, 0], props: { powered: true } }],
    }
    const { fields } = readBot(bot)
    expect(fields.when[0]!.props).toEqual({ powered: "true" })
    const after = edited(file({ bots: { a: bot } }), (draft) =>
      writeBot(draft, "a", "a", { ...planter, at: fields.at, when: fields.when }),
    )
    expect(botsOf(after).a).toEqual({
      use: "continuous",
      place: { block: BOT_BLOCKS.oak_sapling, at: [[1, 1, 1]] },
      when: [{ at: [0, 1, 0], props: { powered: "true" } }],
    })
    parse(after)
  })

  it("leaves no group behind the last bot and reuses its name", () => {
    const one = add(file(), freeBotName(file()))
    expect(freeBotName(one)).toBe("bot-2")
    expect(edited(one, (draft) => removeBot(draft, "bot-1"))).toEqual(file())
  })

  it.each([
    ["minecraft:oak_sapling[stage=0]", true],
    ["minecraft:red_carpet", true],
    ["minecraft:scaffolding[bottom=false,distance=7]", true],
    ["oak_sapling", false],
    ["minecraft:oak_sapling[stage]", false],
    ["minecraft:oak_sapling[stage=0", false],
    ["minecraft:oak_sapling[stage=0,stage=1]", false],
    ["minecraft:oak sapling", false],
  ])("takes %s for a block state: %s", (text, valid) => {
    expect(isBlockState(text)).toBe(valid)
  })

  it("reads the properties of a block for a condition", () => {
    expect(propertiesOf("minecraft:lever[face=wall,powered=false]")).toEqual({
      face: "wall",
      powered: "false",
    })
    expect(propertiesOf("minecraft:stone")).toEqual({})
    expect(propertiesOf(undefined)).toEqual({})
  })

  it("agrees with the simulator on positions outside the range", () => {
    for (const [at, outside] of [
      [[4, 4, 4], false],
      [[0, 0, 0], false],
      [[0, 5, 0], true],
      [[-1, 0, 0], true],
    ] as [[number, number, number], boolean][]) {
      expect(isOutside(file(), at)).toBe(outside)
      const read = () => parse(add(file(), "bot-1", { at: [at] }))
      if (outside) expect(read).toThrow()
      else read()
    }
    expect(isOutside({ bounds: 3 }, [9, 9, 9])).toBe(false)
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
  it("repairs an offset that is not a position by applying zero", () => {
    const range = rangeBetween([0, 0, 0], [4, 4, 4])
    const broken = file({ placementOffset: null })
    expect(edited(broken, (draft) => writeRange(draft, range, [0, 0, 0]))).toEqual(file())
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

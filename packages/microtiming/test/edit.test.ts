import { describe, expect, it } from "vite-plus/test"

import {
  type ActionFields,
  addAction,
  addFoundActions,
  type Config,
  editConfig,
  EditError,
  type EditProblem,
  incompatibleKeys,
  modeOf,
  type ModeTarget,
  readConfig,
  removeAction,
  setMode,
  updateAction,
} from "../src/edit"
import { parseSidecar } from "../src/import/sidecar"
import { expectCode } from "./helpers"

const bounds = { min: [0, 0, 0], max: [4, 4, 4] }
const lever: ActionFields = { type: "lever", at: [2, 0, 1] }
const print = (config: Config) => `${JSON.stringify(config, null, 2)}\n`

function problemOf(run: () => unknown): EditProblem {
  try {
    run()
  } catch (error) {
    if (error instanceof EditError) return error.problem
    throw error
  }
  throw new Error("Expected an EditError")
}

const manual = {
  bounds,
  defaultRoot: "cold",
  actions: { first: lever, flip: lever, last: lever },
  nodes: {
    cold: { on: { first: { to: "open" }, flip: { to: "open", ticks: 3 }, last: { to: "done" } } },
    open: { on: { flip: { to: "cold" }, last: { to: "done" } } },
    done: { stop: true },
  },
}

describe("editConfig", () => {
  const source = {
    bounds,
    mode: "live",
    seed: 1,
    actions: { go: { ...lever, future: { ratio: 0.25, note: "行\n" } } },
    custom: [null, "data", {}, []],
  }
  const spaces = JSON.stringify(source, null, 2)
  const crlf = `${JSON.stringify(source, null, "\t")}\n`.replaceAll("\n", "\r\n")

  it.each([
    ["two spaces", `${spaces}\n`],
    ["no trailing newline", spaces],
    ["tabs", `${JSON.stringify(source, null, "\t")}\n`],
    ["tabs and CRLF", crlf],
  ])("changes only the edited value in a file with %s", (_layout, text) => {
    expect(editConfig(text, () => {})).toBe(text)
    const edited = editConfig(text, (draft) => {
      draft.seed = 2
    })
    expect(edited).toBe(text.replace('"seed": 1', '"seed": 2'))
  })

  it("keeps the layout of a file that the edit leaves as it was", () => {
    const compact = JSON.stringify(source)
    const same = editConfig(compact, (draft) => {
      draft.seed = 1
    })
    expect(same).toBe(compact)
  })

  it("refuses duplicate keys and syntax errors", () => {
    const duplicate = '{"seed": 1, "se\\u0065d": 2}'
    expect(expectCode(() => readConfig(duplicate), "E_INTERACTION_JSON").details).toEqual({
      pointer: "/seed",
    })
    expectCode(() => editConfig(duplicate, () => {}), "E_INTERACTION_JSON")
    expectCode(() => readConfig('{"seed": '), "E_INTERACTION_JSON")
  })

  it.each(["[]", "null", '"text"'])("refuses the root %s", (text) => {
    expect(problemOf(() => readConfig(text))).toEqual({ code: "notObject" })
    expect(problemOf(() => editConfig(text, () => {}))).toEqual({ code: "notObject" })
  })

  it.each(["9007199254740993", "-9007199254740993", "1e400"])(
    "refuses to rewrite %s, which would lose precision",
    (number) => {
      expect(problemOf(() => editConfig(`{"custom": [${number}]}`, () => {}))).toEqual({
        code: "unsafeNumber",
      })
    },
  )

  it("lets an error thrown by the edit through", () => {
    const failure = new Error("stop")
    expect(() =>
      editConfig("{}", () => {
        throw failure
      }),
    ).toThrow(failure)
  })
})

describe("actions", () => {
  it("fills gaps, skips occupied ids of other types and counts only new actions", () => {
    const draft = { actions: { "lever-1": lever, "lever-3": { type: "button", at: [0, 0, 0] } } }
    const found: ActionFields[] = [
      lever,
      { type: "lever", at: [0, 0, 0] },
      { type: "lever", at: [1, 0, 0] },
      { type: "note_block", at: [2, 0, 0] },
    ]
    expect(addFoundActions(draft, found)).toBe(3)
    expect(draft.actions).toEqual({
      "lever-1": lever,
      "lever-2": found[1],
      "lever-3": { type: "button", at: [0, 0, 0] },
      "lever-4": found[2],
      "note-block-1": found[3],
    })
    expect(addFoundActions(draft, found)).toBe(0)
  })

  it("recognizes either door block independently of the chosen click half", () => {
    const actions = {
      top: { type: "door", at: [0, 1, 0], half: "lower" },
      bottom: { type: "door", at: [1, 0, 0], half: "upper" },
    }
    const draft = structuredClone({ actions })
    expect(
      addFoundActions(draft, [
        { type: "door", at: [0, 0, 0] },
        { type: "door", at: [1, 0, 0] },
        { type: "door", at: [0, 2, 0] },
      ]),
    ).toBe(1)
    expect(draft.actions).toEqual({ ...actions, "door-1": { type: "door", at: [0, 2, 0] } })
  })

  it("adds the first action to a file without any", () => {
    const text = editConfig(print({ bounds }), (draft) => addAction(draft, "flip", lever))
    expect(readConfig(text)).toEqual({ bounds, actions: { flip: lever } })
  })

  it("renames every reference in place", () => {
    const explored = {
      bounds,
      defaultRoot: "cold",
      actions: manual.actions,
      explore: { actions: ["last", "flip"], seeds: 2 },
    }
    for (const text of [print(manual), print(explored)]) {
      expect(editConfig(text, (draft) => updateAction(draft, "flip", "toggle", lever))).toBe(
        text.replaceAll('"flip"', '"toggle"'),
      )
    }
  })

  it("refuses an action ID that is malformed or taken", () => {
    const text = print(manual)
    expect(problemOf(() => editConfig(text, (draft) => addAction(draft, "Flip", lever)))).toEqual({
      code: "invalidActionId",
      id: "Flip",
    })
    expect(
      problemOf(() => editConfig(text, (draft) => updateAction(draft, "flip", "", lever))),
    ).toEqual({ code: "invalidActionId", id: "" })
    expect(problemOf(() => editConfig(text, (draft) => addAction(draft, "flip", lever)))).toEqual({
      code: "actionExists",
      id: "flip",
    })
    expect(
      problemOf(() => editConfig(text, (draft) => updateAction(draft, "flip", "last", lever))),
    ).toEqual({ code: "actionExists", id: "last" })
  })

  it("refuses to rename onto a transition that names a missing action", () => {
    const text = print({
      ...manual,
      nodes: { ...manual.nodes, open: { on: { ghost: { to: "cold" } } } },
    })
    expect(
      problemOf(() => editConfig(text, (draft) => updateAction(draft, "flip", "ghost", lever))),
    ).toEqual({ code: "actionInUse", id: "ghost", node: "open" })
  })

  it("removes an action together with its transitions", () => {
    const actions = { flip: lever, last: lever }
    const without = (nodes: Config) => {
      const text = print({ bounds, defaultRoot: "cold", actions, nodes })
      const result = editConfig(text, (draft) => removeAction(draft, "flip"))
      parseSidecar(new TextEncoder().encode(result))
      return readConfig(result)
    }
    const kept = { last: { to: "open" } }
    expect(
      without({
        cold: { on: { flip: { to: "cold" }, ...kept } },
        open: { on: { flip: { to: "cold" } } },
      }),
    ).toEqual({
      bounds,
      defaultRoot: "cold",
      actions: { last: lever },
      nodes: { cold: { on: kept }, open: { stop: true } },
    })
    expect(
      without({ cold: { on: { flip: { to: "open" } } }, open: { on: { last: { to: "cold" } } } }),
    ).toEqual({ bounds, defaultRoot: "cold", actions: { last: lever }, explore: {} })
    // `left` had no other way in. `shared` is still reached through `last`.
    expect(
      without({
        cold: { on: { flip: { to: "left" }, last: { to: "shared" } } },
        left: { on: { last: { to: "beyond" } } },
        beyond: { stop: true },
        shared: { stop: true },
      }).nodes,
    ).toEqual({ cold: { on: { last: { to: "shared" } } }, shared: { stop: true } })
  })

  it("removes an action from the explored subset", () => {
    const explored = print({
      bounds,
      defaultRoot: "cold",
      actions: { flip: lever, hidden: lever },
      explore: { actions: ["flip"], seeds: 2 },
    })
    expect(readConfig(editConfig(explored, (draft) => removeAction(draft, "flip")))).toEqual({
      bounds,
      defaultRoot: "cold",
      actions: { hidden: lever },
      explore: { actions: [], seeds: 2 },
    })
  })

  it("drops options of the previous block type and keeps unknown fields", () => {
    const future = { value: 42 }
    const door = print({ actions: { go: { type: "door", at: [0, 0, 0], half: "lower", future } } })
    const button = editConfig(door, (draft) =>
      updateAction(draft, "go", "go", { type: "button", at: [1, 0, 0], cutUnpress: true }),
    )
    expect(readConfig(button).actions).toEqual({
      go: { type: "button", at: [1, 0, 0], cutUnpress: true, future },
    })
    const plain = editConfig(button, (draft) => updateAction(draft, "go", "go", lever))
    expect(readConfig(plain).actions).toEqual({ go: { ...lever, future } })
  })
})

describe("modes", () => {
  const actions = { flip: lever }
  const nodes = { cold: { on: { flip: { to: "done" } } }, done: { stop: true } }
  const cases: {
    name: string
    from: Config
    target: ModeTarget
    removed: string[]
    to: Config
  }[] = [
    {
      name: "manual to live",
      from: { bounds, defaultRoot: "cold", actions, randomSamples: 2, nodes },
      target: { mode: "live" },
      removed: ["nodes", "randomSamples"],
      to: { bounds, defaultRoot: "cold", actions, mode: "live" },
    },
    {
      name: "explore to live",
      from: { bounds, defaultRoot: "cold", actions, randomSamples: 2, explore: {} },
      target: { mode: "live" },
      removed: ["explore", "randomSamples"],
      to: { bounds, defaultRoot: "cold", actions, mode: "live" },
    },
    {
      name: "live to explore",
      from: { bounds, mode: "live", seed: 7, actions },
      target: { mode: "explore", root: "idle" },
      removed: ["seed"],
      to: { bounds, mode: "graph", defaultRoot: "idle", actions, explore: {} },
    },
    {
      name: "manual to explore",
      from: { bounds, defaultRoot: "cold", actions, randomSamples: 2, nodes },
      target: { mode: "explore", root: "cold" },
      removed: ["nodes"],
      to: { bounds, defaultRoot: "cold", actions, randomSamples: 2, explore: {} },
    },
    {
      name: "live to manual",
      from: { bounds, mode: "live", seed: 7, actions },
      target: { mode: "manual", root: "cold", firstAction: "flip" },
      removed: ["seed"],
      to: { bounds, mode: "graph", defaultRoot: "cold", actions, nodes },
    },
    {
      name: "explore to manual, starting at the default stop name",
      from: { bounds, defaultRoot: "cold", actions, explore: { seeds: 2 } },
      target: { mode: "manual", root: "done", firstAction: "flip" },
      removed: ["explore"],
      to: {
        bounds,
        defaultRoot: "done",
        actions,
        nodes: { done: { on: { flip: { to: "end" } } }, end: { stop: true } },
      },
    },
  ]

  it.each(cases)("switches from $name", ({ from, target, removed, to }) => {
    expect(incompatibleKeys(from, target.mode).toSorted()).toEqual(removed)
    const text = editConfig(print(from), (draft) => setMode(draft, target))
    const config = readConfig(text)
    expect(config).toEqual(to)
    expect(modeOf(config)).toBe(target.mode)
    expect(parseSidecar(new TextEncoder().encode(text)).mode).toBe(
      target.mode === "live" ? "live" : "graph",
    )
  })

  it("needs a first action only to create the manual transitions", () => {
    const explored = print({ bounds, defaultRoot: "cold", explore: {} })
    const target: ModeTarget = { mode: "manual", root: "cold" }
    for (const missing of [target, { ...target, firstAction: "" }]) {
      expect(problemOf(() => editConfig(explored, (draft) => setMode(draft, missing)))).toEqual({
        code: "noFirstAction",
      })
    }
    const text = print({ bounds, defaultRoot: "cold", actions, nodes })
    expect(editConfig(text, (draft) => setMode(draft, target))).toBe(text)
  })
})

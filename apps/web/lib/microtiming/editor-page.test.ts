import { readConfig } from "@gtmc/microtiming/edit"
import { parseSidecar, SimError } from "@gtmc/microtiming/live"
import { describe, expect, it } from "vite-plus/test"

import type { Panel } from "./editor-config"
import { historyKey, placeInFile, placeProblem, problemsOf, stageMarks } from "./editor-page"

const PANELS: Panel[] = ["actions", "run", "rules", "range"]
const bounds = { min: [0, 0, 0], max: [4, 4, 4] }

function failure(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (!(error instanceof SimError)) throw error
    const { code, message, details } = error
    return { code, message: message.slice(code.length + 2), details }
  }
  throw new Error("Expected a SimError")
}

const rejected = (config: object) =>
  failure(() => parseSidecar(new TextEncoder().encode(JSON.stringify(config))))

const place = (config: Record<string, unknown>) => placeProblem(rejected(config), config, PANELS)

describe("placeProblem", () => {
  it("sends what the simulator refuses to the panel that can correct it", () => {
    const base = { bounds, defaultRoot: "cold", explore: {} }
    expect(place({ ...base, rules: { fast: true } })).toMatchObject({
      kind: "field",
      panel: "rules",
      pointer: "/rules/fast",
      reason: { key: "unknownField" },
    })
    expect(place({ bounds, explore: {} })).toMatchObject({
      kind: "field",
      panel: "run",
      reason: { key: "missingField" },
    })
    expect(place({ ...base, bounds: { min: [0, 0, 0], max: [999, 99, 999] } })).toMatchObject({
      kind: "field",
      panel: "range",
      reason: { key: "size" },
    })
    expect(place({ ...base, colour: 1 })).toMatchObject({ kind: "file", pointer: "/colour" })
    expect(
      place({ bounds, defaultRoot: "cold", nodes: { cold: { on: { a: { to: "cold" } } } } }),
    ).toMatchObject({ kind: "file", reason: { key: "unknownAction" } })
  })

  it("treats a panel the page does not have as part of the file", () => {
    const problem = {
      code: "E_INTERACTION_SCHEMA",
      message: "missing field",
      details: { pointer: "/bots/a/use" },
    } as const
    expect(placeProblem(problem, {}, PANELS).kind).toBe("file")
    expect(placeProblem(problem, {}, [...PANELS, "bots"])).toMatchObject({ panel: "bots" })
  })

  it("does not blame the file for limits and states Automatic runs into", () => {
    const pointer = "/nodes/cold.lever-1/on/lever-1"
    const limit = { code: "E_EDGE_TICK_LIMIT", message: "too long", details: { pointer } } as const
    const other = { code: "E_ACTION_TARGET", message: "x", details: { pointer } } as const
    expect(placeProblem(limit, { nodes: {} }, PANELS).kind).toBe("report")
    expect(placeProblem(other, { explore: {} }, PANELS).kind).toBe("report")
    expect(placeProblem(other, { nodes: {} }, PANELS).kind).toBe("file")
    expect(placeProblem("worker", {}, PANELS)).toEqual({ kind: "report", problem: "worker" })
  })
})

it("lists a failure of both check and run once", () => {
  const problem = {
    code: "E_INTERACTION_SCHEMA" as const,
    message: "unknown field",
    details: { pointer: "/x" },
  }
  const failed = () => ({ status: "failed" as const, problem: structuredClone(problem) })
  expect(problemsOf({ check: failed(), run: failed(), discovery: { status: "none" } })).toEqual([
    problem,
  ])
  expect(
    problemsOf({
      check: { status: "valid" },
      run: failed(),
      discovery: { status: "failed", problem: "worker" },
    }),
  ).toEqual([problem, "worker"])
})

it.each([
  ['{\n  "a": 1,\n  oops\n}', { line: 3, column: 3 }],
  ['{\r\n\t"a": 1\r\n\t"b": 2}', { line: 3, column: 3 }],
  ["", { line: 1, column: 1 }],
])("finds the line and column where %j goes wrong", (text, expected) => {
  expect(
    placeInFile(
      text,
      failure(() => readConfig(text)),
    ),
  ).toEqual(expected)
})

describe("stageMarks", () => {
  it("skips malformed entries and keeps the numbers of the others", () => {
    const at = [1, 2, 3]
    const config = {
      bounds: { min: [4, 0, 4], max: [0, 4, 0] },
      actions: { ok: { type: "lever", at }, a: 5, b: { type: "tnt", at }, c: { type: "lever" } },
      bots: { x: null, y: { place: { at: ["no", at] } }, z: { place: { at: 3 } } },
    }
    expect(stageMarks(config, [])).toEqual({
      actions: [{ action: "ok", type: "lever", at }],
      bots: [{ number: 2, at }],
      bounds: { min: [0, 0, 0], max: [4, 4, 4] },
    })
    for (const broken of [null, {}, { actions: [], bots: 1, bounds: { min: at } }]) {
      expect(stageMarks(broken, [])).toEqual({ actions: [], bots: [], bounds: null })
    }
  })

  it("draws a door declared by its upper half from its lower half", () => {
    const actions = { exit: { type: "door", at: [2, 2, 2], half: "upper" } }
    expect(stageMarks({ actions }, [{ type: "door", at: [2, 1, 2] }]).actions).toEqual([
      { action: "exit", type: "door", at: [2, 1, 2], half: "upper" },
    ])
  })
})

it.each([
  [{ key: "z", ctrlKey: true }, "undo"],
  [{ key: "z", metaKey: true }, "undo"],
  [{ key: "Z", ctrlKey: true, shiftKey: true }, "redo"],
  [{ key: "Z", metaKey: true, shiftKey: true }, "redo"],
  [{ key: "y", ctrlKey: true }, "redo"],
  [{ key: "y", metaKey: true }, null],
  [{ key: "z" }, null],
  [{ key: "z", ctrlKey: true, altKey: true }, null],
])("reads %j as %s", (pressed, step) => {
  const none = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }
  expect(historyKey({ ...none, ...pressed })).toBe(step)
})

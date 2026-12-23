import { type ActionFields, addAction, updateAction } from "@gtmc/microtiming/edit"
import { parsePresentation, parseSidecar } from "@gtmc/microtiming/live"
import { describe, expect, it } from "vite-plus/test"

import {
  actionMarks,
  actionOn,
  blockName,
  boxBetween,
  type Edit,
  editDocument,
  type FileKind,
  message,
  putNode,
  readDocument,
  removeNode,
  replaceDocument,
  simulationPicture,
  translate,
} from "./document"
import type { Picture } from "./picture"
import {
  branchesOf,
  branchLabel,
  colorLabel,
  colorOptions,
  cueType,
  findCue,
  moveCue,
  putCue,
  removeCue,
  saveCue,
} from "./timeline"

const bytes = new TextEncoder()
const bounds = { min: [0, 0, 0], max: [4, 4, 4] }
const flip: ActionFields = { type: "lever", at: [2, 0, 1] }
const graph = JSON.stringify({
  bounds,
  placementOffset: [10, 64, -8],
  defaultRoot: "cold",
  actions: { flip },
  nodes: {
    cold: { on: { flip: { to: "delay", ticks: 0 } } },
    delay: { next: { to: "cold", ticks: 5 } },
  },
})

function refusal(edit: Edit) {
  try {
    editDocument("interaction", graph, edit)
  } catch (error) {
    return message(error)
  }
}

const mark = (label: string, pos: number[], active = false) => ({ label, pos, active })

it("puts the corners of a range in order on every axis", () => {
  const box = { min: [-3, 1, 4], max: [2, 5, 9] }
  expect(boxBetween([2, 1, 9], [-3, 5, 4])).toEqual(box)
  expect(boxBetween([-3, 5, 4], [2, 1, 9])).toEqual(box)
})

it("converts what a presentation asks of the picture and what it answers", () => {
  const asked: unknown[] = []
  const picture: Picture = {
    bounds: { min: [0, 0, 0], max: [4, 4, 4] },
    frame: (box) => asked.push(box),
    mark: (marks) => asked.push(marks),
    select: (pos) => asked.push(pos),
    pick({ reject, done }) {
      asked.push(reject([2, 0, 1]))
      done([2, 0, 1])
      return () => undefined
    },
    watchTurn: () => () => undefined,
    name: (pos) => pos.join(),
    target: (at) => ({ type: "lever", at }),
  }
  const shifted = simulationPicture(picture, [10, 64, -8])
  shifted.frame({ min: [12, 64, -7], max: [13, 65, -6] })
  shifted.frame()
  shifted.mark([{ pos: [12, 64, -7], label: "flip", active: false }])
  shifted.select([12, 64, -7])
  shifted.pick({
    prompt: "",
    reject: (pos) => pos.join(),
    done: (pos) => asked.push(pos),
    cancel: () => undefined,
  })
  expect(asked).toEqual([
    { min: [2, 0, 1], max: [3, 1, 2] },
    undefined,
    [mark("flip", [2, 0, 1])],
    [2, 0, 1],
    "12,64,-7",
    [12, 64, -7],
  ])
  expect(shifted.bounds).toEqual({ min: [10, 64, -8], max: [14, 68, -4] })
  expect(shifted.name([12, 64, -7])).toBe("2,0,1")
  expect(shifted.target([12, 64, -7])).toEqual({ type: "lever", at: [12, 64, -7] })
})

describe("actions in the picture", () => {
  const data = {
    actions: {
      flip,
      gate: { type: "door", at: [1, 2, 1] },
      twin: { type: "lever", at: [2, 0, 1] },
      lost: { type: "lever", at: [1, 2] },
      junk: 5,
    },
  }

  it("finds the other user of a block, on either half of a door", () => {
    expect(actionOn(data, { type: "lever", at: [2, 0, 1] }, "flip")).toBe("twin")
    expect(actionOn(data, { type: "door", at: [1, 1, 1] })).toBe("gate")
    expect(actionOn(data, { type: "door", at: [1, 1, 1] }, "gate")).toBeUndefined()
    expect(actionOn(data, { type: "lever", at: [1, 1, 1] })).toBeUndefined()
  })

  it("marks every action that has a position", () => {
    expect(actionMarks(data)).toEqual([
      mark("flip", [2, 0, 1]),
      mark("gate", [1, 2, 1]),
      mark("twin", [2, 0, 1]),
    ])
    expect(actionMarks({ actions: 5 })).toEqual([])
  })

  it("moves the mark of the open action to the block its form chose", () => {
    const { flip: first, gate } = data.actions
    const file = { actions: { flip: first, gate } }
    expect(actionMarks(file, { id: "flip", previous: "flip", at: [3, 0, 0] })).toEqual([
      mark("flip", [3, 0, 0], true),
      mark("gate", [1, 2, 1]),
    ])
    expect(actionMarks(file, { id: "gone", previous: "gone", at: [3, 0, 0] })).toEqual([
      mark("flip", [2, 0, 1]),
      mark("gate", [1, 2, 1]),
      mark("gone", [3, 0, 0], true),
    ])
    // A new action may carry the name of an existing one while its author is still typing.
    expect(actionMarks({ actions: { flip } }, { id: "flip", at: [3, 0, 0] })).toEqual([
      mark("flip", [2, 0, 1]),
      mark("flip", [3, 0, 0], true),
    ])
    expect(actionMarks({ actions: { flip } }, { id: "", at: undefined })).toEqual([
      mark("flip", [2, 0, 1]),
    ])
  })

  it("names blocks for readers", () => {
    expect(blockName("minecraft:note_block")).toBe("Note block")
    expect(blockName("minecraft:dark_oak_door")).toBe("Dark oak door")
    expect(blockName("air")).toBe("Air")
  })
})

describe("interaction edits", () => {
  it("keeps incoming edges, targets, and the initial state connected across renames", () => {
    const result = editDocument("interaction", graph, (draft) => {
      updateAction(draft, "flip", "toggle", flip)
      putNode(draft, "cold", "idle", "on", [
        { from: "toggle", action: "toggle", to: "delay", ticks: 0 },
      ])
      putNode(draft, "delay", "wait", "next", [{ action: "", to: "idle", ticks: 7 }])
    })
    const sidecar = parseSidecar(bytes.encode(result.text))
    if (sidecar.mode !== "graph") throw new Error("Expected a playable graph")
    expect(sidecar.defaultRoot).toBe("idle")
    expect(branchesOf(sidecar.source).map(({ key }) => key)).toEqual(["idle.toggle", "wait"])
    expect(sidecar.source.nodes).toMatchObject({
      idle: { on: { toggle: { to: "wait", ticks: 0 } } },
      wait: { next: { to: "idle", ticks: 7 } },
    })
    expect(sidecar.actions.get("toggle")?.at).toEqual([12, 64, -7])
  })

  it("rejects destructive changes to referenced nodes", () => {
    expect(() => editDocument("interaction", graph, (draft) => removeNode(draft, "delay"))).toThrow(
      /cold/,
    )
    expect(() =>
      editDocument("interaction", graph, (draft) => putNode(draft, "delay", "cold", "stop", [])),
    ).toThrow(/already exists/)
  })

  it("explains a refused action edit", () => {
    expect(refusal((draft) => addAction(draft, "flip", flip))).toBe("Action “flip” already exists.")
  })

  it("preserves extra properties, valid game settings and the original line endings", () => {
    const text =
      JSON.stringify(
        {
          bounds,
          mode: "live",
          rules: { leavesNoDecay: true },
          actions: { go: { type: "door", at: [0, 0, 0], half: "lower", future: { value: 42 } } },
          custom: [null, "data"],
        },
        null,
        "\t",
      ).replaceAll("\n", "\r\n") + "\r\n"
    const result = editDocument("interaction", text, (draft) =>
      updateAction(draft, "go", "reset", flip),
    )
    expect(result.warning).toContain("/custom")
    expect(result.data.actions).toEqual({ reset: { ...flip, future: { value: 42 } } })
    expect(result.data.custom).toEqual([null, "data"])
    expect(result.data.rules).toEqual({ leavesNoDecay: true })
    expect(result.text).toContain('\r\n\t"bounds"')
    expect(result.text.endsWith("\r\n")).toBe(true)
  })
})

describe("files the engine rejects", () => {
  const graphMode = { bounds, defaultRoot: "cold" }
  const camera = { yaw: 0, pitch: 0, ticks: 1 }

  it.each<[FileKind, string, object, string]>([
    ["interaction", "a missing field", { mode: "live" }, "/bounds: "],
    [
      "interaction",
      "a wrong type",
      { ...graphMode, explore: {}, actions: { flip: { type: "lever", at: [1, 2] } } },
      "/actions/flip/at: ",
    ],
    ["interaction", "an unknown field", { mode: "live", bounds, custom: 1 }, "/custom: "],
    [
      "interaction",
      "a deleted action in the explore subset",
      { ...graphMode, explore: { actions: ["gone"] } },
      "/explore/actions/0: ",
    ],
    ["presentation", "a missing field", { cues: [{ camera }] }, "/cues/0/at: "],
    ["presentation", "a wrong type", { cues: {} }, "/cues: "],
    ["presentation", "an unknown field", { cues: [], custom: 1 }, "/custom: "],
  ])("opens an %s file with %s and a warning", (kind, _problem, source, pointer) => {
    const { data, warning } = readDocument(kind, JSON.stringify(source))
    expect(data).toEqual(source)
    expect(warning).toContain(pointer)
  })

  it.each<[string, string, RegExp]>([
    ["a syntax error", "{", /expected key/],
    ["a duplicate key", '{"cues":[], "cu\\u0065s":[]}', /duplicate key/],
    ["an array root", "[]", /notObject/],
  ])("refuses %s", (_problem, text, error) => {
    for (const kind of ["interaction", "presentation"] as const) {
      expect(() => readDocument(kind, text)).toThrow(error)
      expect(() => replaceDocument(kind, '{"custom":1}', text)).toThrow(error)
    }
  })

  it.each<[FileKind, string]>([
    ["interaction", graph],
    ["presentation", '{"cues":[]}'],
  ])("keeps a valid %s file valid", (kind, text) => {
    expect(() =>
      editDocument(kind, text, (draft) => {
        draft.custom = 1
      }),
    ).toThrow(/unknown field/)
    expect(() => replaceDocument(kind, text, '{"custom":1}')).toThrow(/unknown field/)
  })

  it("lets the author fix one problem at a time", () => {
    const source = JSON.stringify({
      defaultRoot: "cold",
      actions: { flip: { type: "lever", at: [1, 2] } },
      explore: { actions: ["gone"] },
    })
    const first = editDocument("interaction", source, (draft) => {
      draft.bounds = bounds
    })
    expect(first.warning).toContain("/actions/flip/at")
    const second = editDocument("interaction", first.text, (draft) =>
      updateAction(draft, "flip", "flip", flip),
    )
    expect(second.warning).toContain("/explore/actions/0")
    const replaced = replaceDocument(
      "interaction",
      second.text,
      JSON.stringify({ ...second.data, explore: { actions: ["lost"] } }),
    )
    expect(replaced.warning).toContain("lost")
    const last = replaceDocument(
      "interaction",
      replaced.text,
      JSON.stringify({ ...second.data, explore: {} }),
    )
    expect(last.warning).toBeUndefined()
  })

  it("repairs malformed transitions beside a malformed node", () => {
    const source = JSON.stringify({
      ...graphMode,
      actions: { flip },
      nodes: { cold: { on: { flip: 5 } }, end: { stop: true }, junk: 7 },
    })
    const result = editDocument("interaction", source, (draft) => {
      removeNode(draft, "junk")
      putNode(draft, "cold", "cold", "on", [{ from: "flip", action: "flip", to: "end" }])
    })
    expect(result.warning).toBeUndefined()
    expect(result.data.nodes).toEqual({
      cold: { on: { flip: { to: "end" } } },
      end: { stop: true },
    })
  })

  it("repairs a cue without a usable anchor or body", () => {
    const cue = { at: { gameTick: 0 }, camera }
    const result = editDocument("presentation", '{"cues":[{"camera":5}]}', (draft) =>
      putCue(draft, "cues", 0, cue),
    )
    expect(result.warning).toBeUndefined()
    expect(result.data.cues).toEqual([cue])
  })

  it("does not guess the kind of an ambiguous or misplaced cue", () => {
    expect(cueType("cues", { camera, text: {} })).toBeUndefined()
    expect(cueType("intro", { outline: {} })).toBeUndefined()
    expect(cueType("intro", { camera, outline: {} })).toBeUndefined()
  })
})

describe("steps of the flow", () => {
  const door = { type: "door", at: [0, 0, 0] }
  const actions = { flip, gate: door, top: { ...door, half: "upper" } }

  it("names every click and automatic step, also of states with dots in their names", () => {
    const nodes = {
      cold: { on: { flip: { to: "cold.flip" }, gate: { to: "end" }, top: { to: "end" } } },
      "cold.wait": { next: { to: "end", ticks: 5 } },
      end: { stop: true },
    }
    const steps = branchesOf({ defaultRoot: "cold", actions, nodes })
    expect(steps.map((step) => [step.key, branchLabel(step), step.halves])).toEqual([
      ["cold.flip", "cold · Click flip", false],
      ["cold.gate", "cold · Click gate", true],
      ["cold.top", "cold · Click top", false],
      ["cold.wait", "cold.wait · Continues by itself", false],
    ])
  })

  it("follows the explored actions without a flow", () => {
    const keys = (explore: object) =>
      branchesOf({ defaultRoot: "a.b", actions, explore }).map(({ key }) => key)
    expect(keys({})).toEqual(["a.b.flip", "a.b.gate", "a.b.top"])
    expect(keys({ actions: ["gate"] })).toEqual(["a.b.gate"])
  })
})

it("keeps the colour of an outline selectable and says when it shows as white", () => {
  const colors = (current: string) => colorOptions(current).map(([color]) => color)
  const usual = ["", "black", "red", "green", "blue"]
  expect(colors("")).toEqual(usual)
  expect(colors("red")).toEqual(usual)
  expect(colors("slow")).toEqual([...usual, "slow"])
  expect(colors("#ffcc00")).toEqual([...usual, "#ffcc00"])
  expect(colorLabel("slow")).toBe("slow")
  expect(colorLabel("#ffcc00")).toBe("#ffcc00 (shows as white)")
})

describe("presentation tracks", () => {
  const camera = { at: { gameTick: 0 }, camera: { yaw: 20, pitch: -10, ticks: 4 } }
  const text = { at: { gameTick: 2 }, text: { en: "Start", zh: "开始" }, ticks: 5 }
  const lower = { branch: "cold.open", half: "lower" } as const
  const upper = { branch: "cold.open", half: "upper" } as const

  it("keeps intro, general cues, and both door tracks independent when reordering and pruning", () => {
    const result = editDocument("presentation", "{}", (draft) => {
      putCue(draft, "intro", undefined, { text: text.text })
      putCue(draft, "cues", undefined, camera)
      putCue(draft, lower, undefined, camera)
      putCue(draft, upper, undefined, text)
      putCue(draft, upper, undefined, camera)
      moveCue(draft, upper, 1, -1)
      removeCue(draft, lower, 0)
    })
    expect(parsePresentation(bytes.encode(result.text))).toEqual({
      intro: [{ text: text.text }],
      cues: [camera],
      branches: { "cold.open": { upper: [camera, text] } },
    })
    expect(() =>
      editDocument("presentation", result.text, (draft) =>
        putCue(draft, { branch: lower.branch }, undefined, text),
      ),
    ).toThrow(/door halves/)
    const cleared = editDocument("presentation", result.text, (draft) => {
      removeCue(draft, upper, 1)
      removeCue(draft, upper, 0)
    })
    expect(parsePresentation(bytes.encode(cleared.text)).branches).toEqual({})
  })

  it("applies the placement offset once to both the event and the outline when changing a caption", () => {
    const context = parseSidecar(bytes.encode(graph))
    const pos = translate([2, 0, 1], context.placementOffset)
    const result = editDocument("presentation", JSON.stringify({ cues: [text] }), (draft) => {
      putCue(draft, "cues", 0, {
        at: { event: "world.write", block: "minecraft:lever", pos, nth: 1 },
        outline: { pos },
      })
    })
    expect(parsePresentation(bytes.encode(result.text)).cues[0]).toEqual({
      at: { event: "world.write", block: "minecraft:lever", pos: [12, 64, -7], nth: 1 },
      outline: { pos: [12, 64, -7] },
    })
  })

  it("keeps the file as it is when a cue is saved without changes", () => {
    const [event, pos, block] = ["world.write", [2, 0, 1], "minecraft:lever"]
    const at = { nth: 2, gameTick: 3, block, pos, event }
    const source = JSON.stringify({ cues: [{ at, outline: { color: "red", pos } }] })
    const result = editDocument("presentation", source, (draft) =>
      putCue(draft, "cues", 0, {
        at: { event, pos, block, gameTick: 3, nth: 2 },
        outline: { pos, color: "red" },
      }),
    )
    expect(JSON.stringify(result.data)).toBe(source)
  })

  it("preserves cue, anchor and body extensions while clearing obsolete trigger options", () => {
    const source = JSON.stringify({
      cues: [
        {
          at: { event: "world.write", pos: [0, 0, 0], extra: "event" },
          outline: { pos: [2, 3, 4], color: "red", extra: "outline" },
          extra: "cue",
        },
      ],
    })
    const result = editDocument("presentation", source, (draft) => {
      putCue(draft, "cues", 0, { at: { gameTick: 6 }, outline: { pos: [0, 0, 0] } })
    })
    expect(result.data.cues).toEqual([
      {
        at: { gameTick: 6, extra: "event" },
        outline: { pos: [0, 0, 0], extra: "outline" },
        extra: "cue",
      },
    ])
  })

  it("rejects out-of-range camera and empty localized caption edits before emitting them", () => {
    expect(() =>
      editDocument("presentation", "{}", (draft) =>
        putCue(draft, "intro", undefined, { camera: { ...camera.camera, pitch: 361 } }),
      ),
    ).toThrow(/360/)
    expect(() =>
      editDocument("presentation", "{}", (draft) =>
        putCue(draft, "cues", undefined, { ...text, text: { en: "", zh: "开始" } }),
      ),
    ).toThrow(/characters/)
  })

  describe("saving a cue after its track changed", () => {
    const [first, original, last, edited] = [1, 2, 3, 4].map((gameTick) => ({
      at: { gameTick },
      camera: camera.camera,
    }))

    it.each<[string, object[], number | undefined, object[]]>([
      ["unchanged", [first, original, last], 1, [first, edited, last]],
      ["moved", [original, first, last], 0, [edited, first, last]],
      ["edited in place", [first, text, last], undefined, [first, edited, last]],
      ["removed before another cue", [first, last], undefined, [first, edited]],
      ["removed from the end", [first], undefined, [first, edited]],
      ["unchanged beside a duplicate", [original, original], 1, [original, edited]],
      [
        "one of two duplicates",
        [original, first, original],
        undefined,
        [original, edited, original],
      ],
    ])("handles a cue that is %s", (_change, cues, found, saved) => {
      expect(findCue(cues, 1, original)).toBe(found)
      const result = editDocument("presentation", JSON.stringify({ cues }), (draft) =>
        saveCue(draft, "cues", 1, original, edited),
      )
      expect(result.data.cues).toEqual(saved)
    })

    it("restores a removed door track", () => {
      const result = editDocument("presentation", "{}", (draft) =>
        saveCue(draft, lower, 1, original, edited),
      )
      expect(result.data.branches).toEqual({ "cold.open": { lower: [edited] } })
    })
  })
})

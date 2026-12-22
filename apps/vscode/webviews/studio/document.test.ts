import { parsePresentation, parseSidecar } from "@gtmc/microtiming/live"
import { describe, expect, it } from "vite-plus/test"

import {
  editDocument,
  putAction,
  putNode,
  readDocument,
  removeAction,
  removeNode,
  setMode,
  simulationBlock,
} from "./document"
import { branchNames, moveCue, putCue, removeCue } from "./timeline"

const bytes = new TextEncoder()
const bounds = { min: [0, 0, 0], max: [4, 4, 4] }
const flip = { type: "lever", at: [2, 0, 1] }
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

describe("interaction edits", () => {
  it("keeps incoming edges, targets, and the initial state connected across renames", () => {
    const result = editDocument("interaction", graph, (draft) => {
      putAction(draft, "flip", "toggle", flip)
      putNode(draft, "cold", "idle", "on", [
        { from: "toggle", action: "toggle", to: "delay", ticks: 0 },
      ])
      putNode(draft, "delay", "wait", "next", [{ action: "", to: "idle", ticks: 7 }])
    })
    const sidecar = parseSidecar(bytes.encode(result.text))
    if (sidecar.mode !== "graph") throw new Error("Expected a playable graph")
    expect(sidecar.defaultRoot).toBe("idle")
    expect(branchNames(sidecar.source)).toEqual(["idle.toggle", "wait"])
    expect(sidecar.source.nodes).toMatchObject({
      idle: { on: { toggle: { to: "wait", ticks: 0 } } },
      wait: { next: { to: "idle", ticks: 7 } },
    })
    expect(sidecar.actions.get("toggle")?.at).toEqual([12, 64, -7])
  })

  it("rejects destructive changes to referenced actions and nodes", () => {
    expect(() =>
      editDocument("interaction", graph, (draft) => removeAction(draft, "flip")),
    ).toThrow(/cold/)
    expect(() => editDocument("interaction", graph, (draft) => removeNode(draft, "delay"))).toThrow(
      /cold/,
    )
    expect(() =>
      editDocument("interaction", graph, (draft) => putNode(draft, "delay", "cold", "stop", [])),
    ).toThrow(/already exists/)
    expect(() =>
      editDocument("interaction", graph, (draft) => putAction(draft, undefined, "flip", flip)),
    ).toThrow(/already exists/)
  })

  it("updates an explicit exploration subset without silently enabling the other actions", () => {
    const text = JSON.stringify({
      bounds,
      defaultRoot: "cold",
      actions: { flip, hidden: flip },
      explore: { actions: ["flip"], seeds: 2 },
    })
    const renamed = editDocument("interaction", text, (draft) =>
      putAction(draft, "flip", "toggle", flip),
    )
    expect(renamed.data.explore).toEqual({ actions: ["toggle"], seeds: 2 })
    const removed = editDocument("interaction", renamed.text, (draft) =>
      removeAction(draft, "toggle"),
    )
    expect(removed.data.explore).toEqual({ actions: [], seeds: 2 })
    expect(removed.data.actions).toEqual({ hidden: flip })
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
      putAction(draft, "go", "reset", flip),
    )
    expect(result.warning).toContain("/custom")
    expect(result.data.actions).toEqual({ reset: { ...flip, future: { value: 42 } } })
    expect(result.data.custom).toEqual([null, "data"])
    expect(result.data.rules).toEqual({ leavesNoDecay: true })
    expect(result.text).toContain('\r\n\t"bounds"')
    expect(result.text.endsWith("\r\n")).toBe(true)
  })

  it("converts between live, explored and manual modes without leaving forbidden options", () => {
    const live = editDocument("interaction", graph, (draft) => {
      setMode(draft, "live", "", "")
      draft.seed = 7
    })
    expect(parseSidecar(bytes.encode(live.text)).mode).toBe("live")
    const automatic = editDocument("interaction", live.text, (draft) =>
      setMode(draft, "explore", "cold", ""),
    )
    expect(parseSidecar(bytes.encode(automatic.text))).toMatchObject({
      mode: "graph",
      explore: ["flip"],
    })
    const manual = editDocument("interaction", automatic.text, (draft) =>
      setMode(draft, "manual", "done", "flip"),
    )
    expect(branchNames(manual.data)).toEqual(["done.flip"])
  })

  it("refuses duplicate JSON keys instead of rewriting a collapsed document", () => {
    expect(() => readDocument("presentation", '{"cues":[], "cu\\u0065s":[]}')).toThrow(
      /duplicate key/,
    )
  })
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
    const pick = simulationBlock(
      { block: "minecraft:lever", pos: [2, 0, 1] },
      context.placementOffset,
    )
    const result = editDocument("presentation", JSON.stringify({ cues: [text] }), (draft) => {
      putCue(draft, "cues", 0, {
        at: { event: "world.write", ...pick, nth: 1 },
        outline: { pos: pick.pos },
      })
    })
    expect(parsePresentation(bytes.encode(result.text)).cues[0]).toEqual({
      at: { event: "world.write", block: pick.block, pos: [12, 64, -7], nth: 1 },
      outline: { pos: [12, 64, -7] },
    })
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
})

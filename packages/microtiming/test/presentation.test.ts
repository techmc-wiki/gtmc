import { describe, expect, it } from "vite-plus/test"

import { parsePresentation, resolveAnchor, type PresentationFile } from "../src/index"
import type { Step } from "../src/wire"
import { expectCode } from "./helpers"

const encode = (text: string) => new TextEncoder().encode(text)
const parse = (value: unknown) => parsePresentation(encode(JSON.stringify(value)))

const valid: PresentationFile = {
  intro: [
    { camera: { yaw: 90, pitch: -20, ticks: 10 } },
    { text: { en: "Watch the piston", zh: "观察活塞" } },
  ],
  cues: [
    {
      at: { kind: "world.write", block: "minecraft:stone_button", pos: [5, 65, 5], nth: 1 },
      camera: { yaw: 180, pitch: 0, ticks: 20 },
    },
    {
      at: { kind: "tileTick.execute.begin", block: "minecraft:observer", pos: [3, 4, 5] },
      text: { en: "Tick runs", zh: "计划刻执行" },
      ticks: 40,
    },
    {
      at: { kind: "blockEvent.execute.end", block: "minecraft:piston", pos: [1, 2, 3] },
      outline: { pos: [1, 2, 3], color: "input" },
    },
  ],
}

const cue = (body: object) => ({
  at: { kind: "world.write", block: "minecraft:stone", pos: [1, 2, 3] },
  ...body,
})

const steps: Step[] = [
  {
    tick: 0,
    seq: 1,
    kind: "world.write",
    block: "minecraft:stone_button",
    effective: true,
    pos: [5, 65, 5],
    parent: null,
    writes: 3,
  },
  {
    tick: 0,
    seq: 2,
    kind: "world.write",
    block: "minecraft:stone_button",
    effective: true,
    pos: [5, 65, 5],
    parent: null,
    writes: 7,
  },
  {
    tick: 1,
    seq: 3,
    kind: "tileTick.execute.begin",
    block: "minecraft:observer",
    effective: true,
    pos: [3, 4, 5],
    parent: null,
    writes: 9,
  },
  {
    tick: 1,
    seq: 4,
    kind: "world.write",
    block: "minecraft:stone",
    effective: false,
    pos: null,
    parent: null,
    writes: 10,
  },
]

describe("parsePresentation", () => {
  it("parses intro entries and all three cue bodies", () => {
    expect(parse(valid)).toEqual(valid)
  })

  it("treats an empty object as no additions", () => {
    expect(parse({})).toEqual({ intro: [], cues: [] })
  })

  it("rejects duplicate keys", () => {
    expectCode(() => parsePresentation(encode('{"cues":[],"cues":[]}')), "E_INTERACTION_JSON")
  })

  it("rejects unknown fields", () => {
    const error = expectCode(() => parse({ cues: [], extra: 1 }), "E_INTERACTION_SCHEMA")
    expect(error.details.pointer).toBe("/extra")
  })

  it("rejects a cue with two bodies", () => {
    expectCode(
      () =>
        parse({
          cues: [
            cue({
              camera: { yaw: 0, pitch: 0, ticks: 10 },
              text: { en: "a", zh: "b" },
              ticks: 10,
            }),
          ],
        }),
      "E_INTERACTION_SCHEMA",
    )
  })

  it("rejects a bad nth", () => {
    expectCode(
      () =>
        parse({
          cues: [
            cue({
              at: { kind: "world.write", block: "minecraft:stone", pos: [1, 2, 3], nth: 0 },
              outline: { pos: [1, 2, 3] },
            }),
          ],
        }),
      "E_INTERACTION_SCHEMA",
    )
  })

  it("rejects empty text", () => {
    expectCode(
      () =>
        parse({
          cues: [cue({ text: { en: "", zh: "计划刻执行" }, ticks: 10 })],
        }),
      "E_INTERACTION_SCHEMA",
    )
  })

  it("rejects tick counts outside 1..1200", () => {
    expectCode(
      () => parse({ cues: [cue({ text: { en: "a", zh: "b" }, ticks: 0 })] }),
      "E_INTERACTION_SCHEMA",
    )
    expectCode(
      () => parse({ cues: [cue({ text: { en: "a", zh: "b" }, ticks: 1201 })] }),
      "E_INTERACTION_SCHEMA",
    )
    expectCode(
      () => parse({ cues: [cue({ camera: { yaw: 0, pitch: 0, ticks: 1201 } })] }),
      "E_INTERACTION_SCHEMA",
    )
  })
})

describe("resolveAnchor", () => {
  it("returns the write count of a unique match", () => {
    expect(
      resolveAnchor(
        { kind: "tileTick.execute.begin", block: "minecraft:observer", pos: [3, 4, 5] },
        steps,
      ),
    ).toBe(9)
  })

  it("selects the nth occurrence", () => {
    expect(
      resolveAnchor(
        { kind: "world.write", block: "minecraft:stone_button", pos: [5, 65, 5], nth: 2 },
        steps,
      ),
    ).toBe(7)
  })

  it("fails an anchor that matches no step", () => {
    const error = expectCode(
      () =>
        resolveAnchor(
          { kind: "blockEvent.execute.end", block: "minecraft:piston", pos: [1, 2, 3] },
          steps,
        ),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.matches).toBe(0)
  })

  it("fails an ambiguous anchor that has no nth", () => {
    const error = expectCode(
      () =>
        resolveAnchor(
          { kind: "world.write", block: "minecraft:stone_button", pos: [5, 65, 5] },
          steps,
        ),
      "E_PRESENTATION_ANCHOR",
    )
    expect(error.details.matches).toBe(2)
  })
})

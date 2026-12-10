import { describe, expect, it } from "vite-plus/test"

import { matchAt, parsePresentation, type PresentationFile } from "../src/index"
import type { Step } from "../src/wire"
import { expectCode } from "./helpers"

const encode = (text: string) => new TextEncoder().encode(text)
const parse = (value: unknown) => parsePresentation(encode(JSON.stringify(value)))
const pos = [1, 2, 3] satisfies Step["pos"]
const camera = { yaw: 90, pitch: -20, ticks: 10 }
const text = { en: "Watch the piston", zh: "观察活塞" }

const valid: PresentationFile = {
  intro: [{ camera }, { text }],
  cues: [{ at: { gameTick: 0 }, camera }],
  branches: {
    running: [{ at: { event: "noteParticle", pos }, text, ticks: 40 }],
    "cold.door": {
      upper: [
        {
          at: { gameTick: 2, event: "world.write", pos, block: "minecraft:oak_door", nth: 1 },
          outline: { pos, color: "input" },
        },
      ],
    },
  },
}

const first: Step = {
  tick: 0,
  seq: 1,
  kind: "world.write",
  phase: "blockTicks.run",
  block: "minecraft:stone",
  pos,
  effective: true,
  parent: null,
  writes: 1,
}
const second: Step = { ...first, tick: 1, writes: 2 }
const third: Step = { ...second, seq: 3, writes: 4 }
const steps = [first, second, { ...second, block: "minecraft:lamp", seq: 2, writes: 3 }, third]

describe("parsePresentation", () => {
  it("parses intro entries, cue bodies, and flat and split branch scopes", () => {
    expect(parse(valid)).toEqual(valid)
  })

  it("treats an empty object as no additions", () => {
    expect(parse({})).toEqual({ intro: [], cues: [], branches: {} })
  })

  it("identifies the presentation file and pointer on duplicate keys", () => {
    const error = expectCode(
      () => parsePresentation(encode('{"branches":{"cold":[],"cold":[]}}')),
      "E_INTERACTION_JSON",
    )
    expect(error.message).toContain("presentation file")
    expect(error.details.pointer).toBe("/branches/cold")
  })

  it("identifies the presentation file on invalid UTF-8", () => {
    const error = expectCode(() => parsePresentation(Uint8Array.of(255)), "E_INTERACTION_JSON")
    expect(error.message).toContain("presentation file is not UTF-8")
  })

  it.each([
    [{}, ""],
    [{ kind: "world.write", pos }, "/kind"],
    [{ gameTick: -1 }, "/gameTick"],
    [{ gameTick: 1.5 }, "/gameTick"],
    [{ event: "world.writ", pos }, "/event"],
    [{ event: "toString", pos }, "/event"],
    [{ event: "world.write" }, "/pos"],
    [{ event: "world.write", pos, block: "stone" }, "/block"],
    [{ event: "world.write", pos, nth: 0 }, "/nth"],
    [{ gameTick: 0, pos }, "/pos"],
    [{ gameTick: 0, block: "minecraft:stone" }, "/block"],
    [{ gameTick: 0, nth: 1 }, "/nth"],
  ])("rejects invalid anchors %j at their exact pointer", (at, suffix) => {
    const error = expectCode(
      () => parse({ branches: { "cold.door": { upper: [{ at, camera }] } } }),
      "E_INTERACTION_SCHEMA",
    )
    expect(error.details.pointer).toBe(`/branches/cold.door/upper/0/at${suffix}`)
  })

  it.each([
    [{ extra: 1 }, "/extra"],
    [{ branches: [] }, "/branches"],
    [{ branches: { "cold.door": { upper: null } } }, "/branches/cold.door/upper"],
    [{ cues: [{ at: { gameTick: 0 }, camera, text, ticks: 1 }] }, "/cues/0"],
    [{ cues: [{ at: { gameTick: 0 }, text: { ...text, en: "" }, ticks: 10 }] }, "/cues/0/text/en"],
    [{ cues: [{ at: { gameTick: 0 }, text, ticks: 0 }] }, "/cues/0/ticks"],
    [{ cues: [{ at: { gameTick: 0 }, text, ticks: 1201 }] }, "/cues/0/ticks"],
    [
      { cues: [{ at: { gameTick: 0 }, camera: { ...camera, ticks: 1201 } }] },
      "/cues/0/camera/ticks",
    ],
  ])("rejects invalid presentation bodies at %j", (value, pointer) => {
    const error = expectCode(() => parse(value), "E_INTERACTION_SCHEMA")
    expect(error.details.pointer).toBe(pointer)
  })
})

describe("matchAt", () => {
  it("counts matching events only within the chosen tick and optional block", () => {
    const at = { event: "world.write", pos, gameTick: 1 } as const
    expect(matchAt({ ...at, block: "minecraft:stone", nth: 2 }, steps, 1)).toEqual([third])
    expect(matchAt({ ...at, block: "minecraft:stone", nth: 3 }, steps, 1)).toEqual([])
    expect(matchAt(at, steps, 1)).toEqual(steps.slice(1))
  })
})

import { describe, expect, it } from "vite-plus/test"

import { SimError } from "../src/errors"
import { decodeLitematic } from "../src/import/litematic"
import { parseSidecar, parseStrictJson } from "../src/import/sidecar"
import { json, litematic } from "./litematic"

function codeOf(fn: () => unknown): string {
  try {
    fn()
  } catch (error) {
    if (error instanceof SimError) return error.code
    throw error
  }
  return "ok"
}

/** A palette pattern that varies along every axis. */
const at = (x: number, y: number, z: number) => (x * 7 + y * 3 + z) % 5

describe("litematic decoding", () => {
  it("unpacks indices that straddle long boundaries", () => {
    // 5 palette entries → 3 bits per index, so index 21 spans bits 63..65.
    const palette = [
      "minecraft:air",
      "minecraft:stone",
      "minecraft:cobblestone",
      "minecraft:smooth_stone",
      "minecraft:stone_bricks",
    ]
    const bp = decodeLitematic(
      litematic([{ position: [0, 0, 0], size: [4, 4, 4], palette, block: at }]),
    )
    const region = bp.regions[0]!
    for (let y = 0; y < 4; y++) {
      for (let z = 0; z < 4; z++) {
        for (let x = 0; x < 4; x++) expect(region.paletteIndex(x, y, z)).toBe(at(x, y, z))
      }
    }
  })

  it("normalizes negative sizes to the minimum corner", () => {
    const bp = decodeLitematic(
      litematic([
        { position: [10, 5, -2], size: [-3, 2, -4], palette: ["minecraft:air"], block: () => 0 },
      ]),
    )
    expect(bp.regions[0]!.min).toEqual([8, 5, -5])
    expect(bp.regions[0]!.size).toEqual([3, 2, 4])
  })

  it("rejects other game versions and overlapping regions", () => {
    const region = {
      position: [0, 0, 0] as [number, number, number],
      size: [2, 2, 2] as [number, number, number],
      palette: ["minecraft:air"],
      block: () => 0,
    }
    expect(codeOf(() => decodeLitematic(litematic([region], { dataVersion: 3700 })))).toBe(
      "E_IMPORT_FORMAT",
    )
    expect(
      codeOf(() => decodeLitematic(litematic([region, { ...region, position: [1, 1, 1] }]))),
    ).toBe("E_IMPORT_FORMAT")
    expect(codeOf(() => decodeLitematic(new Uint8Array([1, 2, 3])))).toBe("E_IMPORT_FORMAT")
  })
})

describe("sidecar parsing", () => {
  const valid = {
    bounds: { min: [0, 0, 0], max: [3, 3, 3] },
    defaultRoot: "a",
    actions: { p: { type: "button", at: [1, 1, 1] } },
    nodes: { a: { on: { p: { to: "a" } } } },
  }

  it("rejects duplicate keys that JSON.parse would collapse", () => {
    expect(codeOf(() => parseStrictJson('{"a":1,"a":2}'))).toBe("E_INTERACTION_JSON")
    expect(parseStrictJson('{"a":[1,{"b":"\\u0041"}],"c":null}')).toEqual({
      a: [1, { b: "A" }],
      c: null,
    })
  })

  it("moves declared coordinates by the placement offset", () => {
    const s = parseSidecar(json({ ...valid, placementOffset: [10, 0, -10] }))
    expect(s.bounds).toEqual({ min: [10, 0, -10], max: [13, 3, -7] })
    expect(s.actions.get("p")!.at).toEqual([11, 1, -9])
  })

  it("defaults to vanilla rules and four samples", () => {
    const sidecar = parseSidecar(json(valid))
    expect(Object.values(sidecar.carpet)).toEqual([false, false, false, false, false])
    expect(sidecar.random).toEqual({ kind: "enumerate", samples: 4 })
  })

  it("preserves explicit rule switches and the sample count", () => {
    const sidecar = parseSidecar(
      json({ ...valid, rules: { hopperCounters: true }, randomSamples: 16 }),
    )
    expect(sidecar.carpet).toMatchObject({ hopperCounters: true, hopperNoItemCost: false })
    expect(sidecar.random).toEqual({ kind: "enumerate", samples: 16 })
  })

  const { nodes: _nodes, ...explored } = valid

  it.each([1, 8])("accepts %i exploration seeds", (seeds) => {
    expect(parseSidecar(json({ ...explored, explore: { seeds } })).random).toEqual({
      kind: "seeds",
      seeds,
    })
  })

  it.each([0, 9, 1.5])("rejects %i exploration seeds", (seeds) => {
    const parse = () => parseSidecar(json({ ...explored, explore: { seeds } }))
    expect(codeOf(parse)).toBe("E_INTERACTION_SCHEMA")
  })

  it.each([
    { explore: { seeds: 2, enumerate: true } },
    { explore: { seeds: 2 }, randomSamples: 2 },
  ])("rejects mixed random configuration %j", (config) => {
    expect(codeOf(() => parseSidecar(json({ ...explored, ...config })))).toBe(
      "E_INTERACTION_SCHEMA",
    )
  })

  it.each([
    ["unknown field", { ...valid, extra: 1 }, "E_INTERACTION_SCHEMA"],
    ["unknown Carpet rule", { ...valid, rules: { foo: true } }, "E_INTERACTION_SCHEMA"],
    ["non-boolean Carpet rule", { ...valid, rules: { hopperCounters: 1 } }, "E_INTERACTION_SCHEMA"],
    ["empty sample set", { ...valid, randomSamples: 0 }, "E_INTERACTION_SCHEMA"],
    ["too many samples", { ...valid, randomSamples: 17 }, "E_INTERACTION_SCHEMA"],
    ["fractional sample count", { ...valid, randomSamples: 1.5 }, "E_INTERACTION_SCHEMA"],
    [
      "automatic quiet edge",
      {
        ...valid,
        nodes: { a: { on: { p: { to: "b" } } }, b: { next: { ticks: "quiet", to: "a" } } },
      },
      "E_INTERACTION_SCHEMA",
    ],
    [
      "maxLaps on a next edge",
      {
        ...valid,
        nodes: { a: { on: { p: { to: "b" } } }, b: { next: { ticks: 1, to: "b", maxLaps: 2 } } },
      },
      "E_INTERACTION_SCHEMA",
    ],
    [
      "default root without on",
      { ...valid, defaultRoot: "b", nodes: { ...valid.nodes, b: { stop: true } } },
      "E_INTERACTION_SCHEMA",
    ],
    [
      "unknown target node",
      { ...valid, nodes: { a: { on: { p: { to: "zz" } } } } },
      "E_UNKNOWN_NODE",
    ],
    ["unknown action", { ...valid, nodes: { a: { on: { q: { to: "a" } } } } }, "E_UNKNOWN_ACTION"],
    [
      "bounds below the world",
      { ...valid, bounds: { min: [0, -65, 0], max: [1, 1, 1] } },
      "E_IMPORT_COORDINATE",
    ],
    [
      "oversized domain",
      { ...valid, bounds: { min: [0, 0, 0], max: [1023, 1, 1023] } },
      "E_IMPORT_INPUT_LIMIT",
    ],
  ])("rejects %s", (_name, sidecar, code) => {
    expect(codeOf(() => parseSidecar(json(sidecar)))).toBe(code)
  })

  it("accepts a manual edge with zero ticks", () => {
    expect(
      parseSidecar(
        json({ ...valid, nodes: { a: { on: { p: { to: "a", ticks: 0 } } } } }),
      ).nodes.get("a"),
    ).toMatchObject({ kind: "root" })
  })
})

import { gunzipSync, gzipSync } from "node:zlib"

import { describe, expect, it } from "vite-plus/test"

import { SimError } from "../src/errors"
import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { parseSidecar, parseStrictJson } from "../src/import/sidecar"
import { createRuleset, StateTable } from "../src/rules"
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

const tagHeader = (type: number, s: string) => Buffer.from([type, 0, s.length, ...Buffer.from(s)])

function entityFixture(): Uint8Array {
  const bytes = gunzipSync(
    litematic([
      {
        position: [11, 64, 12],
        size: [-4, 1, 2],
        palette: ["minecraft:air"],
        block: () => 0,
      },
    ]),
  )
  const string = (k: string, v: string) =>
    Buffer.concat([tagHeader(8, k), Buffer.from([0, v.length]), Buffer.from(v)])
  const list = (k: string, type: number, values: Buffer[]) =>
    Buffer.concat([tagHeader(9, k), Buffer.from([type, 0, 0, 0, values.length]), ...values])
  const floats = (k: string, values: number[], type: 5 | 6) =>
    list(
      k,
      type,
      values.map((v) => {
        const b = Buffer.alloc(type === 5 ? 4 : 8)
        if (type === 5) b.writeFloatBE(v)
        else b.writeDoubleBE(v)
        return b
      }),
    )
  const end = Buffer.from([0])
  const byte = (k: string, v: number) => Buffer.concat([tagHeader(1, k), Buffer.from([v])])
  const stack = [string("id", "minecraft:spruce_log"), byte("Count", 3), end]
  const hopper = Buffer.concat([
    string("id", "minecraft:hopper_minecart"),
    floats("Pos", [-2.5, 0.25, 0.5], 6),
    floats("Motion", [0.125, 0, -0.125], 6),
    floats("Rotation", [90, 0], 5),
    Buffer.from([...tagHeader(5, "FallDistance"), 0x3f, 0x80, 0, 0]),
    byte("OnGround", 1),
    byte("Enabled", 0),
    list("Items", 10, [Buffer.concat([byte("Slot", 2), ...stack])]),
    end,
  ])
  const passenger = Buffer.concat([
    string("id", "minecraft:villager"),
    floats("Pos", [-0.5, 0.25, 0.5], 6),
    end,
  ])
  const boat = Buffer.concat([
    string("id", "minecraft:boat"),
    floats("Pos", [-1.5, 0, 0.5], 6),
    list("Passengers", 10, [passenger]),
    end,
  ])
  const item = Buffer.concat([
    string("id", "minecraft:item"),
    floats("Pos", [-0.5, 0.25, 0.5], 6),
    Buffer.from([...tagHeader(2, "PickupDelay"), 0, 15, ...tagHeader(2, "Age"), 0x80, 0]),
    Buffer.from([...tagHeader(2, "Health"), 0, 3]),
    tagHeader(10, "Item"),
    ...stack,
    end,
  ])
  const outside = Buffer.concat([
    string("id", "minecraft:minecart"),
    floats("Pos", [-3.25, 0.25, 0.5], 6),
    end,
  ])
  // The fixture writer emits an empty Entities list just before the three closing compounds.
  const entities = list("Entities", 10, [hopper, boat, item, passenger, outside])
  return gzipSync(
    Buffer.concat([
      bytes.subarray(0, -3 - tagHeader(9, "Entities").length - 5),
      entities,
      bytes.subarray(-3),
    ]),
  )
}

describe("litematic decoding", () => {
  it("imports a hopper cart, keeps the boat as an obstacle, and drops mobs and passengers", () => {
    const ruleset = createRuleset()
    const world = coldWorld(
      {
        ruleset,
        states: new StateTable(ruleset),
        bounds: { min: [9, 65, 15], max: [13, 67, 18] },
        placementOffset: [1, 1, 3],
      },
      decodeLitematic(entityFixture()),
    )
    const stack = { id: "minecraft:spruce_log", count: 3, tag: null }
    expect(world.record().entities).toMatchObject([
      {
        kind: "hopper_minecart",
        idMod4: 1,
        pos: [9.5, 65.25, 15.5],
        vel: [0.125, 0, -0.125],
        yaw: 90,
        wobble: 0,
        onGround: true,
        fallDistance: 1,
        enabled: false,
        items: [null, null, stack, null, null],
      },
      {
        kind: "obstacle",
        id: "minecraft:boat",
        box: [9.8125, 65, 14.8125, 11.1875, 65.5625, 16.1875],
      },
      {
        kind: "item",
        idMod4: 3,
        pos: [11.5, 65.25, 15.5],
        stack,
        pickupDelay: 15,
        health: 3,
        ageMod40: 0,
        infiniteAge: true,
      },
    ])
    const frame = world.entry(null)
    expect(frame.events).toEqual([])
    expect(frame.core.entities).toEqual([
      { key: 1, kind: "hopper_minecart", pos: [9.5, 65.25, 15.5] },
      { key: 2, kind: "obstacle", pos: [10.5, 65, 15.5] },
      { key: 3, kind: "item", pos: [11.5, 65.25, 15.5], item: stack },
    ])
  })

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
    expect(Object.values(sidecar.carpet).every((enabled) => !enabled)).toBe(true)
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

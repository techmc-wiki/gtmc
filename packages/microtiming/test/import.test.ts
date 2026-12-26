import { gunzipSync, gzipSync } from "node:zlib"

import { describe, expect, it } from "vite-plus/test"

import { SimError } from "../src/errors"
import { coldWorld } from "../src/import/cold"
import { decodeLitematic, LIMITS } from "../src/import/litematic"
import { parseGraphSidecar, parseSidecar } from "../src/import/sidecar"
import { parseStrictJson } from "../src/import/strict-json"
import { prepareLive } from "../src/live/context"
import { LiveSession, type LiveTick } from "../src/live/session"
import { createRuleset, Ruleset, StateTable } from "../src/rules"
import { LIVE_CHECKPOINT_EVERY } from "../src/wire/live"
import { expectCode } from "./helpers"
import { type FixtureRegion, type FixtureTileData, json, litematic } from "./litematic"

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

/** The ids and field names in `entityFixture` that depend on the data version. */
const BASELINE_NAMES = {
  fuse: "Fuse",
  fallDistance: "FallDistance",
  count: "Count",
  stackId: "minecraft:grass",
  boat: "minecraft:boat",
}
const LATEST_NAMES: typeof BASELINE_NAMES = {
  fuse: "fuse",
  fallDistance: "fall_distance",
  count: "count",
  stackId: "minecraft:short_grass",
  boat: "minecraft:oak_boat",
}

function entityFixture(
  dataVersion: number,
  names: Partial<typeof BASELINE_NAMES> = {},
  explosionPower?: number,
  fuseTicks = 37,
): Uint8Array {
  const { fuse, fallDistance, count, stackId, boat: boatId } = { ...BASELINE_NAMES, ...names }
  const bytes = gunzipSync(
    litematic(
      [{ position: [11, 64, 12], size: [-4, 1, 2], palette: ["minecraft:air"], block: () => 0 }],
      { dataVersion },
    ),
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
  const float = (k: string, v: number) => {
    const b = Buffer.alloc(4)
    b.writeFloatBE(v)
    return Buffer.concat([tagHeader(5, k), b])
  }
  const double = (k: string, v: number) => {
    const b = Buffer.alloc(8)
    b.writeDoubleBE(v)
    return Buffer.concat([tagHeader(6, k), b])
  }
  const stack = [
    string("id", stackId),
    count === "Count" ? byte(count, 3) : Buffer.from([...tagHeader(3, count), 0, 0, 0, 3]),
    end,
  ]
  const hopper = Buffer.concat([
    string("id", "minecraft:hopper_minecart"),
    floats("Pos", [-2.5, 0.25, 0.5], 6),
    floats("Motion", [0.125, 0, -0.125], 6),
    floats("Rotation", [90, 0], 5),
    fallDistance === "FallDistance" ? float(fallDistance, 1) : double(fallDistance, 1),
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
    string("id", boatId),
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
  const tnt = Buffer.concat([
    string("id", "minecraft:tnt"),
    floats("Pos", [-0.5, 0.25, 0.5], 6),
    Buffer.from([...tagHeader(2, fuse), 0, fuseTicks]),
    ...(explosionPower === undefined ? [] : [float("explosion_power", explosionPower)]),
    end,
  ])
  const outside = Buffer.concat([
    string("id", "minecraft:minecart"),
    floats("Pos", [-3.25, 0.25, 0.5], 6),
    end,
  ])
  // The fixture writer emits an empty Entities list just before the three closing compounds.
  const entities = list("Entities", 10, [hopper, boat, item, tnt, passenger, outside])
  return gzipSync(
    Buffer.concat([
      bytes.subarray(0, -3 - tagHeader(9, "Entities").length - 5),
      entities,
      bytes.subarray(-3),
    ]),
  )
}

function load(bytes: Uint8Array, ruleset = createRuleset()) {
  return coldWorld(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [0, 0, 0], max: [1, 1, 1] },
      placementOffset: [0, 0, 0],
    },
    decodeLitematic(bytes),
  )
}

function loadEntities(bytes: Uint8Array) {
  const ruleset = createRuleset()
  return coldWorld(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: { min: [9, 65, 15], max: [13, 67, 18] },
      placementOffset: [1, 1, 3],
    },
    decodeLitematic(bytes),
  )
}

/** One block with a block entity at the origin. */
const tileFixture = (dataVersion: number, block: string, data: FixtureTileData) =>
  litematic(
    [
      {
        position: [0, 0, 0],
        size: [1, 1, 1],
        palette: [block],
        block: () => 0,
        tileEntities: [{ pos: [0, 0, 0], data }],
      },
    ],
    { dataVersion },
  )
const CHEST = "minecraft:chest[facing=north,type=single,waterlogged=false]"

const counts = ({ frame }: LiveTick) => frame.core.entities?.map((e) => e.item?.count)

describe("litematic decoding", () => {
  it.each([
    { dataVersion: 3465, names: BASELINE_NAMES, fuse: 37 },
    { dataVersion: 3682, names: { fuse: "fuse" }, fuse: 0 },
    { dataVersion: 3700, names: { fuse: "fuse", stackId: "minecraft:short_grass" }, fuse: 37 },
    { dataVersion: 4671, names: LATEST_NAMES, fuse: 37 },
  ])("imports entities from data version $dataVersion", ({ dataVersion, names, fuse }) => {
    const world = loadEntities(entityFixture(dataVersion, names))
    const stack = { id: "minecraft:grass", count: 3, tag: null }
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
      { kind: "tnt", fuse },
    ])
    const frame = world.entry(null)
    expect(frame.events).toEqual([])
    expect(frame.core.entities).toEqual([
      { key: 1, kind: "hopper_minecart", pos: [9.5, 65.25, 15.5] },
      { key: 2, kind: "obstacle", pos: [10.5, 65, 15.5] },
      { key: 3, kind: "item", pos: [11.5, 65.25, 15.5], item: stack },
      { key: 4, kind: "tnt", pos: [11.5, 65.25, 15.5] },
    ])
  })

  it.each([
    { dataVersion: 4189, field: "absent", stored: 0, fuse: 0 },
    { dataVersion: 4671, field: "absent", stored: 0, fuse: 80 },
    { dataVersion: 4671, field: "fuse", stored: 0, fuse: 0 },
  ])(
    "reads a primed TNT fuse stored as $field at data version $dataVersion as $fuse",
    ({ dataVersion, field, stored, fuse }) => {
      const bytes = entityFixture(dataVersion, { ...LATEST_NAMES, fuse: field }, undefined, stored)
      expect(loadEntities(bytes).record().entities?.at(-1)).toMatchObject({ kind: "tnt", fuse })
    },
  )

  it.each([
    ["minecraft:pale_oak_boat", "minecraft:boat"],
    ["minecraft:bamboo_raft", "minecraft:boat"],
    ["minecraft:dark_oak_chest_boat", "minecraft:chest_boat"],
    ["minecraft:bamboo_chest_raft", "minecraft:chest_boat"],
  ])("imports %s as the 1.20.1 obstacle %s", (boat, baseline) => {
    const world = loadEntities(entityFixture(4671, { ...LATEST_NAMES, boat }))
    const twin = loadEntities(entityFixture(3465, { boat: baseline }))
    expect(world.record()).toEqual(twin.record())
  })

  it("accepts only the default explosion power on primed TNT", () => {
    const world = loadEntities(entityFixture(4671, LATEST_NAMES, 4))
    expect(world.record()).toEqual(loadEntities(entityFixture(3465)).record())
    const custom = entityFixture(4671, LATEST_NAMES, 6)
    const error = expectCode(() => decodeLitematic(custom), "E_UNSUPPORTED_MECHANISM")
    expect(error.details).toEqual({ nbtPath: ".Regions.r0.Entities[3].explosion_power" })
  })

  it("keeps the younger imported age through a live merge, checkpoint and rewind", () => {
    const blueprint = decodeLitematic(entityFixture(3465, { stackId: "minecraft:stone" }))
    const source = blueprint.regions[0]!
    const drop = source.entities.find(({ nbt }) => nbt.get("id") === "minecraft:item")!
    const age = 6000 - LIVE_CHECKPOINT_EVERY - 1
    source.entities = [age, age + 1, -32768].map((value) =>
      Object.assign({}, drop, { nbt: new Map(drop.nbt).set("Age", { type: 2, value }) }),
    )
    const bounds = { min: [10, 63, 12], max: [11, 65, 13] }
    const { ctx, cold } = prepareLive(blueprint, parseSidecar(json({ mode: "live", bounds })))
    cold.place([10, 63, 12], ctx.states.parse("minecraft:stone"))
    const session = new LiveSession(ctx, cold.record(), 0)
    for (let tick = 1; tick < LIVE_CHECKPOINT_EVERY; tick++) session.advance()
    expect(counts(session.advance())).toEqual([6, 3])
    const expired = session.advance()
    expect(counts(expired)).toEqual([3])
    expect(session.replay(expired.tick, expired.tick, false).map(counts)).toEqual([[3]])
    session.rewind(expired.tick - 1)
    expect(counts(session.advance())).toEqual([3])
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

  const region: FixtureRegion = {
    position: [0, 0, 0],
    size: [2, 2, 2],
    palette: ["minecraft:stone"],
    block: () => 0,
  }

  it.each([
    [6, 3465],
    [6, 3578],
    [6, 3698],
    [6, 3700],
    [7, 4671],
  ])("imports format %i with data version %i as gzip or raw NBT", (version, dataVersion) => {
    const bytes = litematic([region], { version, dataVersion })
    const world = load(bytes)
    expect(world.states.get(world.getState([0, 0, 0])).name).toBe("minecraft:stone")
    expect(load(gunzipSync(bytes)).record()).toEqual(world.record())
  })

  it("validates the CRC and length of every gzip member and rejects truncation", () => {
    const raw = gunzipSync(litematic([region]))
    const first = gzipSync(raw.subarray(0, 32))
    const bytes = Buffer.concat([first, gzipSync(raw.subarray(32))])
    expect(load(bytes).record()).toEqual(load(raw).record())
    for (const end of [first.length, bytes.length]) {
      for (const offset of [end - 8, end - 4]) {
        const corrupt = Buffer.from(bytes)
        corrupt[offset] = corrupt[offset]! ^ 1
        expectCode(() => decodeLitematic(corrupt), "E_IMPORT_FORMAT")
      }
    }
    expectCode(() => decodeLitematic(bytes.subarray(0, -1)), "E_IMPORT_FORMAT")
  })

  it("rejects raw NBT above the decompressed size limit", () => {
    const bytes = new Uint8Array(LIMITS.nbtBytes + 1)
    expect(expectCode(() => decodeLitematic(bytes), "E_IMPORT_INPUT_LIMIT")).toMatchObject({
      message: "E_IMPORT_INPUT_LIMIT: decompressed NBT too large",
      details: { limit: LIMITS.nbtBytes },
    })
  })

  it("rejects gzip NBT that inflates beyond the decompressed size limit", () => {
    const bytes = gzipSync(new Uint8Array(LIMITS.nbtBytes + 1))
    expect(expectCode(() => decodeLitematic(bytes), "E_IMPORT_INPUT_LIMIT")).toMatchObject({
      details: { limit: LIMITS.nbtBytes },
    })
  })

  it("rejects litematic format 8", () => {
    const bytes = litematic([region], { version: 8 })
    expect(expectCode(() => decodeLitematic(bytes), "E_IMPORT_FORMAT").details).toEqual({
      nbtPath: ".Version",
    })
  })

  it.each([2565, 4672])("rejects data version %i at MinecraftDataVersion", (dataVersion) => {
    expect(
      expectCode(() => decodeLitematic(litematic([region], { dataVersion })), "E_IMPORT_FORMAT"),
    ).toMatchObject({
      message: `E_IMPORT_FORMAT: MinecraftDataVersion ${dataVersion} is not 1.16–1.21.11`,
      details: { nbtPath: ".MinecraftDataVersion" },
    })
  })

  it.each([
    { dataVersion: 2586, level: "0", name: "minecraft:cauldron", properties: {} },
    { dataVersion: 2586, level: "2", name: "minecraft:water_cauldron", properties: { level: "2" } },
    { dataVersion: 2730, level: "2", name: "minecraft:cauldron", properties: { level: "2" } },
  ])(
    "reads cauldron level $level at data version $dataVersion as $name",
    ({ dataVersion, level, name, properties }) => {
      const palette = [`minecraft:cauldron[level=${level}]`]
      const bytes = litematic([{ ...region, palette }], { dataVersion })
      expect(decodeLitematic(bytes).regions[0]?.palette).toEqual([{ name, properties }])
    },
  )

  it("fills block properties a 1.17 save lacks from the default state", () => {
    const palette = ["minecraft:oak_leaves[distance=7,persistent=true]"]
    const world = load(litematic([{ ...region, palette }], { dataVersion: 2730 }))
    expect(world.states.get(world.getState([0, 0, 0])).name).toBe(
      "minecraft:oak_leaves[distance=7,persistent=true,waterlogged=false]",
    )
  })

  const renames = [
    { dataVersion: 3691, saved: "minecraft:short_grass", id: "minecraft:short_grass" },
    { dataVersion: 3692, saved: "minecraft:short_grass", id: "minecraft:grass" },
    { dataVersion: 4540, saved: "minecraft:iron_chain", id: "minecraft:iron_chain" },
    { dataVersion: 4541, saved: "minecraft:iron_chain", id: "minecraft:chain" },
  ]

  it.each(renames)(
    "reads block $saved at data version $dataVersion as $id",
    ({ dataVersion, saved, id }) => {
      const bytes = litematic([{ ...region, palette: [saved] }], { dataVersion })
      expect(decodeLitematic(bytes).regions[0]?.palette).toEqual([{ name: id, properties: {} }])
    },
  )

  it.each([
    ...renames,
    { dataVersion: 3799, saved: "minecraft:turtle_scute", id: "minecraft:turtle_scute" },
    { dataVersion: 3800, saved: "minecraft:turtle_scute", id: "minecraft:scute" },
    { dataVersion: 4671, saved: "iron_chain", id: "minecraft:chain" },
    { dataVersion: 2586, saved: "grass_path", id: "minecraft:dirt_path" },
    { dataVersion: 4671, saved: "example:iron_chain", id: "example:iron_chain" },
  ])("reads item $saved at data version $dataVersion as $id", ({ dataVersion, saved, id }) => {
    const bytes = tileFixture(dataVersion, CHEST, { Items: [{ Slot: 0, id: saved }] })
    const items = decodeLitematic(bytes).regions[0]?.tileEntities[0]?.nbt.get("Items")
    expect(Array.isArray(items) && items[0] instanceof Map && items[0].get("id")).toBe(id)
  })

  it.each(["furnace", "blast_furnace", "smoker"])(
    "loads a 1.21.11 %s with the timers of its 1.20.1 twin",
    (id) => {
      const block = `minecraft:${id}[facing=north,lit=true]`
      const world = load(
        tileFixture(4671, block, {
          lit_time_remaining: 90,
          lit_total_time: 1600,
          cooking_time_spent: 40,
          cooking_total_time: 200,
          Items: [{ Slot: 1, id: "minecraft:coal", count: 2 }],
        }),
      )
      expect(world.getFurnaceTimer([0, 0, 0])).toMatchObject({
        burnTime: 90,
        cookTime: 40,
        cookTimeTotal: 200,
      })
      const twin = tileFixture(3465, block, {
        BurnTime: 90,
        CookTime: 40,
        CookTimeTotal: 200,
        Items: [{ Slot: 1, id: "minecraft:coal", Count: 2 }],
      })
      expect(world.record()).toEqual(load(twin).record())
    },
  )

  it("reads 1.21.11 stack counts and compares stacks by their components", () => {
    const id = "minecraft:stone"
    const name = { "minecraft:custom_name": "A" }
    const world = load(
      tileFixture(4671, CHEST, {
        Items: [
          { Slot: 0, id, count: 5 },
          { Slot: 1, id },
          { Slot: 2, id, components: {} },
          {
            Slot: 3,
            id,
            components: { ...name, "minecraft:custom_data": { compound: { a: 1, b: "x" } } },
          },
          {
            Slot: 4,
            id,
            components: { "minecraft:custom_data": { compound: { b: "x", a: 1 } }, ...name },
          },
          { Slot: 5, id, components: name },
          { Slot: 6, id, components: { custom_name: "A" } },
          { Slot: 7, id, components: { "example:max_stack_size": 16 } },
        ],
      }),
    )
    const [counted, single, empty, left, right, other, unqualified, foreign] =
      world.getInventory([0, 0, 0]) ?? []
    expect(counted).toEqual({ id, count: 5, tag: null })
    expect(single).toEqual({ id, count: 1, tag: null })
    expect(empty).toEqual(single)
    expect(left?.tag).toEqual(expect.any(String))
    expect(right).toEqual(left)
    expect(other?.tag).not.toBe(left?.tag)
    expect(unqualified).toEqual(other)
    expect(foreign?.tag).toContain("example:max_stack_size")
  })

  it.each([
    { key: "minecraft:max_stack_size", value: 16 },
    { key: "!minecraft:max_stack_size", value: { compound: {} } },
    { key: "max_stack_size", value: 16 },
    { key: "!max_stack_size", value: { compound: {} } },
  ])("rejects an item with the component $key", ({ key, value }) => {
    const id = "minecraft:stone"
    const bytes = tileFixture(4671, CHEST, {
      Items: [
        { Slot: 0, id },
        { Slot: 4, id, components: { [key]: value } },
      ],
    })
    expect(expectCode(() => decodeLitematic(bytes), "E_UNSUPPORTED_MECHANISM").details).toEqual({
      nbtPath: `.Regions.r0.TileEntities[0].Items[1].components.${key}`,
    })
  })

  describe("unsupported blocks", () => {
    const lava = "minecraft:lava"
    const machine = "example:machine"
    // Along x from -1: lava, stone, lava | (gap) | machine, lava.
    const blueprint = decodeLitematic(
      litematic([
        {
          position: [-1, 0, 0],
          size: [3, 1, 1],
          palette: ["example:unused", `${lava}[level=0]`, "minecraft:stone"],
          block: (x) => (x === 1 ? 2 : 1),
          tileEntities: [{ pos: [2, 0, 0], data: {} }],
        },
        {
          position: [4, 0, 0],
          size: [2, 1, 1],
          palette: [machine, `${lava}[level=8]`],
          block: (x) => x,
        },
      ]),
    )
    const loadBetween = (minX: number, maxX: number) => {
      const ruleset = createRuleset()
      return coldWorld(
        {
          ruleset,
          states: new StateTable(ruleset),
          bounds: { min: [minX + 10, 64, -7], max: [maxX + 10, 64, -7] },
          placementOffset: [10, 64, -7],
        },
        blueprint,
      )
    }

    it.each([
      {
        minX: 0,
        maxX: 5,
        blocks: [
          { block: lava, count: 2, at: [1, 0, 0] },
          { block: machine, count: 1, at: [4, 0, 0] },
        ],
      },
      { minX: 0, maxX: 3, blocks: [{ block: lava, count: 1, at: [1, 0, 0] }] },
      { minX: 2, maxX: 4, blocks: [{ block: machine, count: 1, at: [4, 0, 0] }] },
    ])("lists those from x=$minX to x=$maxX together", ({ minX, maxX, blocks }) => {
      const error = expectCode(() => loadBetween(minX, maxX), "E_UNSUPPORTED_MECHANISM")
      const names = blocks.map(({ block }) => block).join(", ")
      expect(error.message).toBe(`E_UNSUPPORTED_MECHANISM: unsupported blocks: ${names}`)
      expect(error.details).toEqual({ blocks })
    })

    it.each(["before", "after"])("lists them with an incomplete container %s them", (place) => {
      const barrel: FixtureRegion = {
        position: [0, 0, 0],
        size: [1, 1, 1],
        palette: ["minecraft:barrel[facing=up,open=false]"],
        block: () => 0,
        tileEntities: [{ pos: [0, 0, 0], data: { id: "minecraft:barrel", LootTable: "a:b" } }],
      }
      const flow: FixtureRegion = {
        ...barrel,
        position: [1, 0, 0],
        palette: [`${lava}[level=0]`],
        tileEntities: [],
      }
      const bytes = litematic(place === "before" ? [barrel, flow] : [flow, barrel])
      expect(expectCode(() => load(bytes), "E_UNSUPPORTED_MECHANISM").details).toEqual({
        blocks: [{ block: lava, count: 1, at: [1, 0, 0] }],
      })
    })

    it("loads when the bounds exclude all of them", () => {
      const world = loadBetween(0, 0)
      expect(world.states.get(world.getState([10, 64, -7])).name).toBe("minecraft:stone")
    })
  })

  it("strips powered=false from a head at data version 3571", () => {
    const palette = ["minecraft:skeleton_skull[powered=false,rotation=0]"]
    const bytes = litematic([{ ...region, palette }], { dataVersion: 3571 })
    expect(decodeLitematic(bytes).regions[0]?.palette).toEqual([
      { name: "minecraft:skeleton_skull", properties: { rotation: "0" } },
    ])
  })

  it("rejects a powered property on a head before data version 3571", () => {
    const palette = ["minecraft:skeleton_skull[powered=false,rotation=0]"]
    const bytes = litematic([{ ...region, palette }], { dataVersion: 3570 })
    // The default ruleset rejects skulls before inspecting their properties.
    const ruleset = new Ruleset([{ id: "minecraft:skeleton_skull" }])
    expect(expectCode(() => load(bytes, ruleset), "E_IMPORT_FORMAT")).toMatchObject({
      message: "E_IMPORT_FORMAT: invalid property powered=false for minecraft:skeleton_skull",
      details: { pos: [0, 0, 0], nbtPath: ".Regions.r0.BlockStatePalette[0]" },
    })
  })

  it.each([
    {
      state: "minecraft:skeleton_skull[powered=true,rotation=0]",
      listed: "minecraft:skeleton_skull",
    },
    {
      state: "minecraft:barrier[waterlogged=true]",
      listed: "minecraft:barrier[waterlogged=true]",
    },
    {
      state: "minecraft:redstone_ore[lit=true]",
      listed: "minecraft:redstone_ore[lit=true]",
    },
  ])("lists $state with other unsupported blocks, only in bounds", ({ state, listed }) => {
    // Along x: a dry barrier, the state under test, lava. The bounds span x=0 to x=1.
    const loadAt = (x: number) =>
      load(
        litematic(
          [
            {
              position: [x, 0, 0],
              size: [3, 1, 1],
              palette: ["minecraft:barrier[waterlogged=false]", state, "minecraft:lava[level=0]"],
              block: (dx) => dx,
            },
          ],
          { dataVersion: 3578 },
        ),
      )
    expect(expectCode(() => loadAt(-1), "E_UNSUPPORTED_MECHANISM").details).toEqual({
      blocks: [
        { block: listed, count: 1, at: [0, 0, 0] },
        { block: "minecraft:lava", count: 1, at: [1, 0, 0] },
      ],
    })
    const world = loadAt(1)
    expect(world.states.get(world.getState([1, 0, 0])).name).toBe("minecraft:barrier")
  })

  it("normalizes a chest stack without changing a lever's powered property", () => {
    const lever = "minecraft:lever[face=floor,facing=north,powered=true]"
    const world = load(
      litematic(
        [
          {
            ...region,
            size: [2, 2, 1],
            palette: ["minecraft:stone", CHEST, lever, "minecraft:air"],
            block: (x, y) => x + 2 * y,
            tileEntities: [
              {
                pos: [1, 0, 0],
                data: { Items: [{ Slot: 0, id: "minecraft:short_grass", Count: 3 }] },
              },
            ],
          },
        ],
        { dataVersion: 3692 },
      ),
    )
    expect(world.getInventory([1, 0, 0])?.[0]).toEqual({
      id: "minecraft:grass",
      count: 3,
      tag: null,
    })
    expect(world.states.get(world.getState([0, 1, 0])).name).toBe(lever)
  })

  it("rejects overlapping regions", () => {
    expect(
      codeOf(() => decodeLitematic(litematic([region, { ...region, position: [1, 1, 1] }]))),
    ).toBe("E_IMPORT_FORMAT")
  })

  it("reports malformed raw NBT", () => {
    expect(() => decodeLitematic(new Uint8Array([1, 2, 3]))).toThrow("NBT root is not a compound")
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
    const sidecar = parseGraphSidecar(json(valid))
    expect(Object.values(sidecar.carpet).every((enabled) => !enabled)).toBe(true)
    expect(sidecar.random).toEqual({ kind: "enumerate", samples: 4 })
  })

  it("preserves explicit rule switches and the sample count", () => {
    const sidecar = parseGraphSidecar(
      json({ ...valid, rules: { hopperCounters: true }, randomSamples: 16 }),
    )
    expect(sidecar.carpet).toMatchObject({ hopperCounters: true, hopperNoItemCost: false })
    expect(sidecar.random).toEqual({ kind: "enumerate", samples: 16 })
  })

  const { nodes: _nodes, ...explored } = valid

  it.each([1, 8])("accepts %i exploration seeds", (seeds) => {
    expect(parseGraphSidecar(json({ ...explored, explore: { seeds } })).random).toEqual({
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
      parseGraphSidecar(
        json({ ...valid, nodes: { a: { on: { p: { to: "a", ticks: 0 } } } } }),
      ).nodes.get("a"),
    ).toMatchObject({ kind: "root" })
  })
})

describe("live sidecar parsing", () => {
  const bounds = { min: [0, 0, 0], max: [3, 3, 3] }
  const live = { mode: "live", bounds }

  it("defaults the seed and accepts the largest seed", () => {
    expect(parseSidecar(json(live))).toMatchObject({ mode: "live", seed: 0 })
    expect(parseSidecar(json({ ...live, seed: 2 ** 31 - 1 }))).toMatchObject({
      mode: "live",
      seed: 2 ** 31 - 1,
    })
  })

  it.each([
    [{ ...live, nodes: {} }, "/nodes"],
    [{ ...live, explore: {} }, "/explore"],
    [{ ...live, randomSamples: 2 }, "/randomSamples"],
    [{ ...live, seeds: 2 }, "/seeds"],
    [{ bounds, defaultRoot: "cold", explore: {}, seed: 0 }, "/seed"],
    [{ ...live, seed: -1 }, "/seed"],
    [{ ...live, seed: 1.5 }, "/seed"],
    [{ ...live, seed: 2 ** 31 }, "/seed"],
  ])("rejects %j at %s", (value, pointer) => {
    expect(
      expectCode(() => parseSidecar(json(value)), "E_INTERACTION_SCHEMA").details.pointer,
    ).toBe(pointer)
  })
})

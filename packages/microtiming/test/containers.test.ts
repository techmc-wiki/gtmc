import { describe, expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { compile } from "../src/index"
import { createRuleset, StateTable } from "../src/rules"
import { isReceivingPower } from "../src/rules/redstone"
import { canonicalJson, type Pos } from "../src/wire"
import { offset } from "../src/world/geometry"
import { CheckedRandom } from "../src/world/random"
import { type Randomness, World } from "../src/world/world"
import {
  blueprintOf,
  BOUNDS,
  branchFor,
  childrenOf,
  compileWith,
  expectCode,
  type GraphPublication,
  trackOf,
} from "./helpers"
import { type FixtureTileData, json } from "./litematic"

type Cells = [Pos, string][]
type Tiles = [Pos, FixtureTileData][]
type Items = Extract<FixtureTileData[string], unknown[]>

const SOURCE: Pos = [5, 65, 5]
const TARGET: Pos = [6, 65, 5]
const SWITCH: Pos = [4, 65, 5]
const STONE = "minecraft:stone"
const BARREL = "minecraft:barrel[facing=up,open=false]"
const CHEST = "minecraft:chest[facing=north,type=single,waterlogged=false]"
const HOPPER = "minecraft:hopper[enabled=true,facing=east]"
const SHULKER = "minecraft:purple_shulker_box[facing=up]"
const DROPPER = "minecraft:dropper[facing=east,triggered=false]"
const DISPENSER = "minecraft:dispenser[facing=east,triggered=false]"
const LEVER = "minecraft:lever[face=floor,facing=north,powered=false]"
const PISTON = "minecraft:piston[extended=false,facing=east]"

function item(Slot: number, Count: number, id = STONE, tag?: Items[number]["tag"]): Items[number] {
  return { Slot, Count, id, tag }
}

function placed(cells: Cells, tiles: Tiles) {
  const ruleset = createRuleset()
  return coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds: BOUNDS, placementOffset: [0, 0, 0] },
    decodeLitematic(blueprintOf(cells, tiles)),
  )
}

function comparator(pos: Pos, facing: string, output: number): { cells: Cells; tiles: Tiles } {
  return {
    cells: [
      [pos, `minecraft:comparator[facing=${facing},mode=compare,powered=${output !== 0}]`],
      [offset(pos, "down"), STONE],
    ],
    tiles: [[pos, { OutputSignal: output }]],
  }
}

function compilePulse(cells: Cells, tiles: Tiles, actionAt = SWITCH) {
  return compileWith(
    cells,
    {
      defaultRoot: "ready",
      actions: { press: { type: "button", at: actionAt } },
      nodes: { ready: { on: { press: { to: "done" } } }, done: { stop: true } },
    },
    tiles,
  )
}

function pulseCells(source: string, extra: Cells = [], switchAt = SWITCH): Cells {
  return [
    [SOURCE, source],
    ...extra,
    [switchAt, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
    [offset(switchAt, "down"), STONE],
  ]
}

function pressed(pub: GraphPublication) {
  const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
  return { branch, ...trackOf(pub, branch) }
}

describe("container comparator inputs", () => {
  it.each([
    [BARREL, [], 0],
    [CHEST, [item(0, 1)], 1],
    [DROPPER, Array.from({ length: 9 }, (_, i) => item(i, 16, "minecraft:ender_pearl")), 15],
    [
      DISPENSER,
      [item(0, 2, "minecraft:wooden_sword"), item(1, 10, "minecraft:ender_pearl"), item(2, 18)],
      5,
    ],
    [
      DISPENSER,
      [item(0, 1, "minecraft:wooden_sword"), item(1, 10, "minecraft:ender_pearl"), item(2, 24)],
      4,
    ],
    [
      SHULKER,
      [item(0, 1, "minecraft:wooden_sword"), item(1, 10, "minecraft:ender_pearl"), item(2, 20)],
      2,
    ],
    [
      SHULKER,
      [item(0, 1, "minecraft:wooden_sword"), item(1, 10, "minecraft:ender_pearl"), item(2, 19)],
      1,
    ],
    [
      HOPPER,
      [item(0, 1, "minecraft:wooden_sword"), item(1, 12, "minecraft:ender_pearl"), item(2, 25)],
      6,
    ],
  ] satisfies [string, Items, number][])(
    "reads %s with Java float fullness (%j → %d)",
    (source, items, output) => {
      // ScreenHandler.java:1025–1034; the two shulker cases straddle 1.0 by one item.
      const c = comparator([5, 65, 4], "south", output)
      expect(
        placed(
          [[SOURCE, source], ...c.cells],
          [[SOURCE, { Items: items }], ...c.tiles],
        ).getComparatorOutput([5, 65, 4]),
      ).toBe(output)
    },
  )

  it("reads a double trapped chest through a conductor from either half, but not with either lid blocked", () => {
    const left: Pos = [6, 65, 5]
    const right: Pos = [7, 65, 5]
    const chests: Cells = [
      [left, CHEST.replace("chest", "trapped_chest").replace("single", "left")],
      [right, CHEST.replace("chest", "trapped_chest").replace("single", "right")],
    ]
    const full = Array.from({ length: 27 }, (_, i) => item(i, 64))
    for (const blocked of [null, left, right]) {
      const leftRead = comparator([6, 65, 3], "south", blocked ? 0 : 8)
      const rightRead = comparator([7, 65, 3], "south", blocked ? 0 : 8)
      const cells: Cells = [
        ...chests,
        ...leftRead.cells,
        ...rightRead.cells,
        [[6, 65, 4], STONE],
        [[7, 65, 4], STONE],
      ]
      if (blocked) cells.push([offset(blocked, "up"), STONE])
      const world = placed(cells, [
        [left, {}],
        [right, { Items: full }],
        ...leftRead.tiles,
        ...rightRead.tiles,
      ])
      expect([
        world.getComparatorOutput([6, 65, 3]),
        world.getComparatorOutput([7, 65, 3]),
      ]).toEqual(blocked ? [0, 0] : [8, 8])
    }
  })
})

it("moves into the right half of a blocked double chest before the left and dirties both in vanilla order", () => {
  const right: Pos = [7, 65, 5]
  const nLeft = comparator([6, 65, 4], "south", 0)
  const nRight = comparator([7, 65, 4], "south", 0)
  const sourceRead = comparator([5, 65, 6], "north", 1)
  const { events } = pressed(
    compilePulse(
      pulseCells(DROPPER, [
        [TARGET, CHEST.replace("single", "left")],
        [right, CHEST.replace("single", "right")],
        [offset(right, "up"), STONE],
        ...nLeft.cells,
        ...nRight.cells,
        ...sourceRead.cells,
      ]),
      [
        [SOURCE, { Items: [item(0, 1)] }],
        [TARGET, {}],
        [right, {}],
        ...nLeft.tiles,
        ...nRight.tiles,
        ...sourceRead.tiles,
      ],
    ),
  )
  // HopperBlockEntity.java:252–279; DoubleInventory#markDirty dirties first then second.
  expect(
    events.frames[3]!.flatMap((e) => {
      if (e.kind === "world.inventory") return [["write", e.targetPos, e.slot, e.after]]
      if (e.kind === "nc.call" && e.callSite === "update_comparators") {
        return [["dirty", e.neighborPos, e.targetPos]]
      }
      return []
    }),
  ).toEqual([
    ["write", right, 0, { id: STONE, count: 1, tag: null }],
    ["dirty", right, [7, 65, 4]],
    ["dirty", right, [7, 65, 4]],
    ["dirty", TARGET, [6, 65, 4]],
    ["write", SOURCE, 0, null],
    ["dirty", SOURCE, [5, 65, 6]],
  ])
})

it.each([CHEST, BARREL, HOPPER])(
  "inserts into %s in slot order, merging only equal typed NBT below the item max",
  (target) => {
    const pearl = "minecraft:ender_pearl"
    const { events } = pressed(
      compilePulse(pulseCells(DROPPER, [[TARGET, target]]), [
        [SOURCE, { Items: [item(8, 3, pearl, { z: "demo", a: 1 })] }],
        [
          TARGET,
          {
            Items: [
              item(0, 15, pearl, { a: { byte: 1 }, z: "demo" }),
              item(1, 16, pearl, { a: 1, z: "demo" }),
              item(2, 15, pearl, { a: 1, z: "demo" }),
            ],
          },
        ],
      ]),
    )
    expect(
      events.frames[3]!.filter((e) => e.kind === "world.inventory").map((e) => [
        e.targetPos,
        e.slot,
        e.after?.count,
      ]),
    ).toEqual([
      [TARGET, 2, 16],
      [SOURCE, 8, 2],
    ])
  },
)

it.each([
  [SHULKER, item(0, 1, "minecraft:black_shulker_box"), []],
  [BARREL, item(0, 1), Array.from({ length: 27 }, (_, i) => item(i, 64))],
] satisfies [string, Items[number], Items][])(
  "keeps the item on insertion refusal by %s but still sends source comparator NC",
  (target, source, items) => {
    const pos: Pos = [5, 65, 7]
    const c = comparator(pos, "north", source.id.endsWith("shulker_box") ? 2 : 1)
    const pub = compileWith(
      pulseCells(DROPPER, [[TARGET, target], [[5, 65, 6], STONE], ...c.cells]),
      {
        defaultRoot: "ready",
        actions: { press: { type: "button", at: SWITCH } },
        nodes: { ready: { on: { press: { to: "ready" } } } },
      },
      [[SOURCE, { Items: [source] }], [TARGET, { Items: items }], ...c.tiles],
    )
    const branch = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    expect(branch.targetNodeId).toBe(branch.sourceNodeId)
    const firing = trackOf(pub, branch).events.frames[3]!
    // DropperBlock.java:43–59: a rejected transfer writes back the original and marks the source dirty.
    expect(
      firing.filter((e) => e.kind === "nc.call" && e.callSite === "update_comparators"),
    ).toMatchObject([{ targetPos: pos, neighborPos: SOURCE }])
    expect(
      firing.filter((e) => e.kind === "update.enqueue" && e.entryKind === "StatefulEntry"),
    ).toMatchObject([{ capturedTargetState: c.cells[0]![1], targets: [pos] }])
  },
)

it("schedules via quasi-connectivity before the flag-4 latch write; PP wakes the observer but no NC is sent", () => {
  const support = offset(SOURCE, "up")
  const lever = offset(support, "west")
  const observe = offset(SOURCE, "south")
  const world = placed(
    [
      [SOURCE, DISPENSER],
      [support, "minecraft:glass"],
      [lever, LEVER.replace("face=floor,facing=north", "face=wall,facing=west")],
      [observe, "minecraft:observer[facing=north,powered=false]"],
    ],
    [[SOURCE, { Items: [item(4, 2)] }]],
  )
  const toggle = { type: "lever", at: lever, id: "flip" } as const
  const on = world.entry(toggle)
  expect(isReceivingPower(world, SOURCE)).toBe(false)
  expect(isReceivingPower(world, support)).toBe(true)
  const callback = on.events.find((e) => e.kind === "nc.respond.begin" && e.state === DISPENSER)!
  const children = childrenOf(on.events, callback)
  expect(children.map((e) => e.kind).slice(0, 2)).toEqual(["tileTick.enqueue", "world.write"])
  expect(children[0]).toMatchObject({ item: { pos: SOURCE, triggerTick: 4, priority: 0 } })
  expect(children[1]).toMatchObject({
    flags: 4,
    after: { state: DISPENSER.replace("false", "true") },
  })
  expect(children.filter((e) => e.kind === "nc.call")).toEqual([])
  expect(
    on.events.find((e) => e.kind === "tileTick.enqueue" && e.item.block === "minecraft:observer"),
  ).toMatchObject({ item: { pos: observe, triggerTick: 2 } })
  const restored = World.restore(world.ctx, world.record(), {
    pick: () => 0,
    sample: () => Object.assign(new CheckedRandom(42n), { sample: 0, samples: 1 }),
  })
  expect(restored.entry(toggle).core.delta).toContainEqual({
    pos: SOURCE,
    state: DISPENSER,
  })
  for (let tick = 1; tick < 4; tick++) {
    expect(restored.step().events.some((e) => e.kind === "dispense")).toBe(false)
  }
  const firing = restored.step()
  expect(firing.events.find((e) => e.kind === "dispense")).toMatchObject({
    targetPos: SOURCE,
    slot: 4,
    tick: 4,
  })
  expect(restored.getInventory(SOURCE)?.[4]?.count).toBe(1)
  expect(world.getInventory(SOURCE)?.[4]?.count).toBe(2)
})

it("notifies comparators north, east through stone, south, then west and updates analog output two ticks later", () => {
  const reads = [
    comparator([5, 65, 4], "south", 1),
    comparator([7, 65, 5], "west", 1),
    comparator([5, 65, 6], "north", 1),
    comparator([4, 65, 5], "east", 1),
  ]
  const button: Pos = [5, 66, 5]
  const { events } = pressed(
    compilePulse(
      [
        [SOURCE, DROPPER.replace("east", "down")],
        [offset(SOURCE, "down"), BARREL],
        [TARGET, STONE],
        ...reads.flatMap((c) => c.cells),
        [button, "minecraft:stone_button[face=wall,facing=south,powered=false]"],
        [[5, 66, 4], STONE],
      ],
      [
        [SOURCE, { Items: [item(0, 1)] }],
        [offset(SOURCE, "down"), {}],
        ...reads.flatMap((c) => c.tiles),
      ],
      button,
    ),
  )
  const positions = reads.map((r) => r.cells[0]![0])
  expect(
    events.frames[3]!.filter(
      (e) => e.kind === "nc.call" && e.callSite === "update_comparators",
    ).map((e) => e.targetPos),
  ).toEqual(positions)
  expect(
    events.frames[5]!.filter((e) => e.kind === "world.comparatorOutput").map((e) => [
      e.targetPos,
      e.before,
      e.after,
    ]),
  ).toEqual(positions.map((p) => [p, 1, 0]))
})

it("does not merge separately loaded NaN float or double tags", () => {
  const source = item(0, 2, STONE, { f: { float: NaN }, d: { double: NaN } })
  const destination = item(0, 1, STONE, source.tag)
  const { events } = pressed(
    compilePulse(pulseCells(DROPPER, [[TARGET, BARREL]]), [
      [SOURCE, { Items: [source] }],
      [TARGET, { Items: [destination] }],
    ]),
  )
  // NbtFloat.java:89–91 and NbtDouble.java:89–91 compare primitive values with ==.
  expect(events.frames[3]!.filter((e) => e.kind === "world.inventory")).toMatchObject([
    { targetPos: TARGET, slot: 1, before: null, after: { count: 1 } },
    { targetPos: SOURCE, slot: 0, before: { count: 2 }, after: { count: 1 } },
  ])
})

it("records empty dispenser firing without inventory writes or comparator notifications", () => {
  const c = comparator(offset(SOURCE, "north"), "south", 0)
  const pub = compileWith(
    pulseCells(DISPENSER, c.cells),
    {
      defaultRoot: "ready",
      actions: { press: { type: "button", at: SWITCH } },
      nodes: { ready: { on: { press: { to: "ready" } } } },
    },
    [[SOURCE, {}], ...c.tiles],
  )
  const { events } = pressed(pub)
  expect(events.frames[3]!.map((e) => e.kind)).toEqual([
    "tileTick.dequeue",
    "tileTick.execute.begin",
    "dispense",
    "tileTick.execute.end",
  ])
  expect(events.frames[3]![2]).toMatchObject({ slot: -1, targetPos: SOURCE })
})

it("uses equal weights over nonempty slots and writes back the selected physical slot", () => {
  const slots = [1, 3, 5, 7]
  const cold = placed(pulseCells(DROPPER), [
    [SOURCE, { Items: slots.map((slot) => item(slot, slot)) }],
  ])
  const randomness: Randomness = {
    pick: () => 2,
    sample: () => Object.assign(new CheckedRandom(42n), { sample: 0, samples: 1 }),
  }
  const world = World.restore(cold.ctx, cold.record(), randomness)
  world.entry({ type: "button", at: SWITCH, id: "press" })
  for (let tick = 1; tick < 4; tick++) world.step()
  const { events } = world.step()
  // DispenserBlockEntity.java:32–44: reservoir selection gives each occupied slot probability 1/N.
  expect(
    events.filter(
      (e) => e.kind === "random.pick" || e.kind === "dispense" || e.kind === "world.inventory",
    ),
  ).toMatchObject([
    { kind: "random.pick", site: "dispenseSlot", weights: [0.25, 0.25, 0.25, 0.25], outcome: 2 },
    { kind: "dispense", slot: 5, targetPos: SOURCE },
    { kind: "world.inventory", slot: 5, before: { count: 5 }, after: { count: 4 } },
  ])
})

it("rejects a registered dispenser behavior only when its stack is selected", () => {
  const tiles: Tiles = [[SOURCE, { Items: [item(0, 1, "minecraft:arrow")] }]]
  expect(placed([[SOURCE, DISPENSER]], tiles).getInventory(SOURCE)?.[0]?.id).toBe("minecraft:arrow")
  expect(
    expectCode(() => compilePulse(pulseCells(DISPENSER), tiles), "E_UNSUPPORTED_MECHANISM").details,
  ).toMatchObject({ pos: SOURCE, item: "minecraft:arrow" })
})

it("reports the tick of an unsupported live dispenser shot", () => {
  const blueprint = blueprintOf(pulseCells(DISPENSER), [
    [SOURCE, { Items: [item(0, 1, "minecraft:arrow")] }],
  ])
  const sidecar = json({
    mode: "live",
    bounds: BOUNDS,
    actions: { press: { type: "button", at: SWITCH } },
  })
  expect(
    expectCode(() => compile({ blueprint, sidecar }), "E_UNSUPPORTED_MECHANISM").details,
  ).toMatchObject({ tick: 603, pos: SOURCE, item: "minecraft:arrow" })
})

it("keeps inventory-only node differences", () => {
  const pub = compilePulse(pulseCells(DROPPER, [[TARGET, BARREL]]), [
    [SOURCE, { Items: [item(7, 4)] }],
    [TARGET, {}],
  ])
  const { branch, core, events } = pressed(pub)
  expect(branch.targetNodeId).not.toBe(branch.sourceNodeId)
  expect(events.frames[3]!.filter((e) => e.kind === "world.inventory")).toMatchObject([
    { targetPos: TARGET, slot: 0, before: null, after: { count: 1 } },
    { targetPos: SOURCE, slot: 7, before: { count: 4 }, after: { count: 3 } },
  ])
  expect(core.frames[3]!.delta).toEqual([])
  const source = pub.manifest.nodes[branch.sourceNodeId]!.snapshot
  const target = pub.manifest.nodes[branch.targetNodeId]!.snapshot
  if (source.kind !== "snapshot" || target.kind !== "snapshot") {
    throw new Error("expected snapshot refs")
  }
  expect(source.object).toMatchObject({ sha256: expect.any(String) })
  // The transfer changes only inventories, so both nodes publish the one cold snapshot.
  expect(source.object.sha256).toBe(target.object.sha256)
})

it("rejects a declared return to a node that differs only by a consumed stack", () => {
  const error = expectCode(
    () =>
      compileWith(
        pulseCells(DROPPER, [[TARGET, BARREL]]),
        {
          defaultRoot: "ready",
          actions: { press: { type: "button", at: SWITCH } },
          nodes: { ready: { on: { press: { to: "ready" } } } },
        },
        [
          [SOURCE, { Items: [item(3, 2)] }],
          [TARGET, {}],
        ],
      ),
    "E_TARGET_STATE_MISMATCH",
  )
  expect(error.details.firstDifference).toBe(`cells(${SOURCE.join(",")})[2][1][3].count: 2 ≠ 1`)
})

it("round-trips inventory tags through a checkpoint without aliasing mutable slots", () => {
  const world = placed(
    [[SOURCE, BARREL]],
    [[SOURCE, { Items: [item(26, 12, "minecraft:egg", { b: 9, a: "🍳\0" })] }]],
  )
  const record = world.record()
  const restored = World.restore(world.ctx, JSON.parse(canonicalJson(record)))
  expect(restored.getInventory(SOURCE)?.[26]).toEqual({
    id: "minecraft:egg",
    count: 12,
    tag: '{"a":"🍳\\u0000","b":[3,"9"]}',
  })
  expect(canonicalJson(restored.record())).toBe(canonicalJson(record))
  World.restore(world.ctx, record).writeInventorySlot(SOURCE, 26, null)
  expect(World.restore(world.ctx, record).getInventory(SOURCE)?.[26]?.count).toBe(12)
})

describe("container cold import", () => {
  it("rejects pending loot, unknown items and missing block entities", () => {
    expect(
      expectCode(
        () =>
          placed([[SOURCE, BARREL]], [[SOURCE, { LootTable: "minecraft:chests/simple_dungeon" }]]),
        "E_INITIAL_STATE_INCOMPLETE",
      ).details.nbtPath,
    ).toBe(".Regions.r0.TileEntities[0].LootTable")
    expect(
      expectCode(
        () =>
          placed([[SOURCE, BARREL]], [[SOURCE, { Items: [item(0, 1, "minecraft:unknown_item")] }]]),
        "E_UNSUPPORTED_MECHANISM",
      ).details.nbtPath,
    ).toBe(".Regions.r0.TileEntities[0].Items[0].id")
    expectCode(() => placed([[SOURCE, BARREL]], []), "E_INITIAL_STATE_INCOMPLETE")
  })

  it.each([undefined, "minecraft:chest"])("rejects a barrel tile with id %s", (id) => {
    expect(
      expectCode(() => placed([[SOURCE, BARREL]], [[SOURCE, { id }]]), "E_INITIAL_STATE_INCOMPLETE")
        .details,
    ).toMatchObject({ pos: SOURCE, nbtPath: ".Regions.r0.TileEntities[0].id" })
  })

  it("rejects an open barrel without the viewer recheck", () => {
    expect(
      expectCode(
        () => placed([[SOURCE, BARREL.replace("false", "true")]], [[SOURCE, {}]]),
        "E_INITIAL_STATE_INCOMPLETE",
      ).details.pos,
    ).toEqual(SOURCE)
  })

  it("locks using flag 4 and supports wire on its top without a full face", () => {
    const wire = [5, 66, 5] satisfies Pos
    const world = placed(
      [
        [SOURCE, HOPPER],
        [SWITCH, LEVER],
        [offset(SWITCH, "down"), STONE],
        [wire, "minecraft:redstone_wire[east=none,north=none,power=0,south=none,west=none]"],
      ],
      [[SOURCE, {}]],
    )
    expect(world.isSideSolidFullSquare(SOURCE, "up")).toBe(false)
    expect(world.hasTopRim(SOURCE)).toBe(true)
    expect(
      world
        .entry({ type: "lever", id: "flip", at: SWITCH })
        .events.find((e) => e.kind === "world.write" && e.targetPos?.join() === SOURCE.join()),
    ).toMatchObject({ flags: 4, after: { state: HOPPER.replace("true", "false") } })
  })
})

it("pushes into an empty hopper before the receiver's ticker decrements its cooldown", () => {
  const world = placed(pulseCells(DROPPER, [[TARGET, HOPPER]]), [
    [SOURCE, { Items: [item(0, 1)] }],
    [TARGET, {}],
  ])
  world.entry({ type: "button", at: SWITCH, id: "press" })
  for (let tick = 1; tick < 4; tick++) world.step()
  const { events } = world.step()
  // DropperBlock.java:43–59; HopperBlockEntity.java:90–97,268–277: non-hopper source sets 8, followed by the tick.
  expect(
    events.filter((e) => e.kind === "transfer.begin" || e.kind === "transfer.end"),
  ).toMatchObject([
    {
      kind: "transfer.begin",
      phase: "blockTicks.run",
      mode: "insert",
      sourcePos: SOURCE,
      targetPos: TARGET,
    },
    { kind: "transfer.end", moved: { id: STONE, count: 1 } },
  ])
  expect(world.getInventory(SOURCE)?.[0]).toBeNull()
  expect(world.getInventory(TARGET)?.[0]).toEqual({ id: STONE, count: 1, tag: null })
  expect(world.getHopperTimer(TARGET)).toEqual({ cooldown: 7, lastTickTime: 4 })
})

it.each([0, 1])("consumes bone meal after an accepted sapling application (roll %i)", (outcome) => {
  const cold = placed(
    pulseCells(DISPENSER, [
      [TARGET, "minecraft:birch_sapling[stage=0]"],
      [offset(TARGET, "down"), "minecraft:dirt"],
    ]),
    [[SOURCE, { Items: [item(0, 1, "minecraft:bone_meal")] }]],
  )
  const world = World.restore(cold.ctx, cold.record(), {
    pick: () => outcome,
    sample() {
      throw new Error("stage zero does not generate a tree")
    },
  })
  world.entry({ type: "button", at: SWITCH, id: "press" })
  for (let tick = 1; tick < 4; tick++) world.step()
  const { events } = world.step()
  // BoneMealItem.java:59–76; DispenserBehavior.java:457–471: the grow write precedes write-back,
  // and even a failed growth roll consumes one on a fertilizable sapling.
  expect(
    events
      .filter(
        (e) =>
          e.kind === "dispense" ||
          e.kind === "random.pick" ||
          e.kind === "world.write" ||
          e.kind === "world.inventory",
      )
      .map((e) => e.kind),
  ).toEqual([
    "dispense",
    "random.pick",
    ...(outcome === 1 ? ["world.write"] : []),
    "world.inventory",
  ])
  expect(world.getInventory(SOURCE)?.[0]).toBeNull()
  expect(world.states.prop(world.getState(TARGET), "stage")).toBe(String(outcome))
})

it.each([CHEST, BARREL, HOPPER, DROPPER, DISPENSER, SHULKER])(
  "piston cannot carry %s; a shulker is destroyed and notifies comparators",
  (target) => {
    const read = comparator([6, 65, 4], "south", 1)
    const cold = placed(
      [
        [SOURCE, PISTON],
        [TARGET, target],
        [SWITCH, LEVER],
        [offset(SWITCH, "down"), STONE],
        ...read.cells,
      ],
      [[TARGET, { Items: [item(0, 1)] }], ...read.tiles],
    )
    const world =
      target === SHULKER
        ? World.restore(
            { ...cold.ctx, gamerules: { doTileDrops: false, randomTickSpeed: 3 } },
            cold.record(),
          )
        : cold
    world.entry({ type: "lever", id: "flip", at: SWITCH })
    const tick = world.step()
    if (target === SHULKER) {
      expect(world.getInventory(TARGET)).toBeUndefined()
      expect(
        tick.events.find((e) => e.kind === "nc.call" && e.callSite === "update_comparators"),
      ).toMatchObject({ neighborPos: TARGET, targetPos: [6, 65, 4] })
    } else {
      expect(world.states.get(world.getState(SOURCE)).name).toBe(PISTON)
      expect(world.getInventory(TARGET)?.[0]?.count).toBe(1)
    }
  },
)

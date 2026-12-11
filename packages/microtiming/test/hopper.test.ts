import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import type { CarpetRules } from "../src/rules/registry"
import type { Pos } from "../src/wire"
import { offset } from "../src/world/geometry"
import { World } from "../src/world/world"
import { blueprintOf, BOUNDS } from "./helpers"
import type { FixtureTileData } from "./litematic"

const A: Pos = [5, 66, 5]
const B: Pos = [5, 65, 5]
const C: Pos = [5, 64, 5]
const HOPPER = "minecraft:hopper[enabled=true,facing=down]"
const CHEST = "minecraft:chest[facing=north,type=single,waterlogged=false]"
const STONE = { id: "minecraft:stone", count: 1, tag: null }

function placed(cells: [Pos, string][], tiles: [Pos, FixtureTileData][], carpet?: CarpetRules) {
  const ruleset = createRuleset()
  return coldWorld(
    {
      ruleset,
      states: new StateTable(ruleset),
      bounds: BOUNDS,
      placementOffset: [0, 0, 0],
      carpet,
    },
    decodeLitematic(blueprintOf(cells, tiles)),
  )
}

it.each([[[A, B]], [[B, A]]] satisfies [Pos[]][])(
  "preserves one-item chain timing in ticker order %j",
  (tickerActive) => {
    const cells: [Pos, string][] = [
      [A, HOPPER],
      [B, HOPPER],
      [C, CHEST],
    ]
    const tiles: [Pos, FixtureTileData][] = [
      [A, { Items: [{ Slot: 0, Count: 1, id: STONE.id }] }],
      [B, { TransferCooldown: 2 }],
      [C, {}],
    ]
    for (const [origin, side, facing, powered] of [
      [A, "north", "south", true],
      [B, "west", "east", false],
      [C, "north", "south", false],
    ] as const) {
      const read = offset(origin, side)
      cells.push(
        [read, `minecraft:comparator[facing=${facing},mode=compare,powered=${powered}]`],
        [offset(read, "down"), STONE.id],
      )
      tiles.push([read, { OutputSignal: Number(powered) }])
    }
    const cold = placed(cells, tiles)
    const world = World.restore(cold.ctx, { ...cold.record(), tickerActive })
    const first = world.step()
    // HopperBlockEntity.java:90–122,134–158,252–280: transfer dirty, push dirty, then sender dirty.
    expect(
      first.events.flatMap((e) =>
        e.kind === "nc.call" && e.callSite === "update_comparators" ? [e.neighborPos] : [],
      ),
    ).toEqual([B, B, A])
    expect(world.getInventory(B)?.[0]).toEqual(STONE)
    expect(world.getHopperTimer(A).cooldown).toBe(8)
    // When B runs first it is assigned 7; otherwise it is assigned 8 and ticks down once.
    expect(world.getHopperTimer(B).cooldown).toBe(7)
    for (let tick = 2; tick < 8; tick++) world.step()
    expect(world.getInventory(C)?.[0]).toBeNull()
    const eighth = world.step()
    expect(
      eighth.events.flatMap((e) =>
        e.kind === "nc.call" && e.callSite === "update_comparators" ? [e.neighborPos] : [],
      ),
    ).toEqual([C, C, C, B])
    expect(world.getInventory(C)?.[0]).toEqual(STONE)
  },
)

it("pulls the RIGHT half first even from below the blocked LEFT half", () => {
  const right = offset(A, "east")
  const world = placed(
    [
      [A, CHEST.replace("single", "left")],
      [right, CHEST.replace("single", "right")],
      [offset(right, "up"), STONE.id],
      [B, HOPPER],
    ],
    [
      [A, { Items: [{ Slot: 0, Count: 1, id: "minecraft:coal" }] }],
      [right, { Items: [{ Slot: 26, Count: 1, id: STONE.id }] }],
      [B, {}],
    ],
  )
  world.step()
  // ChestBlock.java:266–285,320–352; HopperBlockEntity.java:194–204,312–344.
  expect(world.getInventory(B)?.[0]).toEqual(STONE)
  expect(world.getInventory(right)?.[26]).toBeNull()
  expect(world.getInventory(A)?.[0]?.id).toBe("minecraft:coal")
})

it.each([
  ["down", "minecraft:raw_iron", 0],
  ["east", "minecraft:coal", 1],
  ["east", "minecraft:raw_iron", null],
] as const)("routes %s hopper input into the correct furnace slot (%s)", (facing, id, slot) => {
  const target = offset(B, facing)
  const cold = placed(
    [
      [B, HOPPER.replace("facing=down", `facing=${facing}`)],
      [target, "minecraft:furnace[facing=north,lit=false]"],
    ],
    [
      [B, { Items: [{ Slot: 0, Count: 1, id }] }],
      [target, {}],
    ],
  )
  const world = World.restore(cold.ctx, { ...cold.record(), tickerActive: [B, target] })
  world.step()
  // AbstractFurnaceBlockEntity.java:369–385,409–452: top resets cook total; side only accepts fuel/bucket.
  expect(world.getInventory(target)).toEqual(
    [0, 1, 2].map((i) => (i === slot ? { id, count: 1, tag: null } : null)),
  )
  expect(world.getInventory(B)?.[0]?.id).toBe(slot === null ? id : undefined)
  expect(world.getFurnaceTimer(target).cookTimeTotal).toBe(slot === 0 ? 200 : 0)
})

it("leaves a locked hopper at cooldown zero without pulling or pushing", () => {
  const world = placed(
    [
      [A, CHEST],
      [B, HOPPER.replace("true", "false")],
      [C, CHEST],
      [offset(B, "east"), "minecraft:redstone_block"],
    ],
    [
      [A, { Items: [{ Slot: 0, Count: 1, id: STONE.id }] }],
      [B, { Items: [{ Slot: 0, Count: 1, id: STONE.id }] }],
      [C, {}],
    ],
  )
  world.step()
  const idle = world.step()
  // HopperBlockEntity.java:90–109: the cooldown is clamped before checking ENABLED.
  expect(world.getHopperTimer(B)).toEqual({ cooldown: 0, lastTickTime: 2 })
  expect(idle.events.some((e) => e.kind === "transfer.begin")).toBe(false)
  expect(world.getInventory(A)?.[0]).toEqual(STONE)
  expect(world.getInventory(B)?.[0]).toEqual(STONE)
  expect(world.getInventory(C)?.[0]).toBeNull()
})

it("counts and clears every slot when facing wool", () => {
  const world = placed(
    [
      [B, HOPPER],
      [C, "minecraft:red_wool"],
    ],
    [
      [
        B,
        {
          Items: Array.from({ length: 5 }, (_, Slot) => ({ Slot, Count: Slot + 1, id: STONE.id })),
        },
      ],
    ],
    {
      hopperCounters: true,
      hopperCountersUnlimitedSpeed: false,
      hopperNoItemCost: false,
      dispenserNoItemCost: false,
      dropperNoItemCost: false,
      explosionNoBlockDamage: false,
      redstoneTorchNoBurnout: false,
      leavesNoDecay: false,
    },
  )
  // Carpet 1.4.112 HopperBlockEntity_counterMixin.java:25–59: add then clear all five nonempty slots.
  expect(
    world
      .step()
      .events.filter((e) => e.kind === "counter.add")
      .map((e) => [e.color, e.item.count]),
  ).toEqual([
    ["red", 1],
    ["red", 2],
    ["red", 3],
    ["red", 4],
    ["red", 5],
  ])
  expect(world.getInventory(B)).toEqual([null, null, null, null, null])
  expect(world.getHopperTimer(B).cooldown).toBe(8)
})

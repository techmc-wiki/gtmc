import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { AIR, createRuleset, StateTable } from "../src/rules"
import { receivedStrongPower } from "../src/rules/redstone"
import type { Pos } from "../src/wire"
import { FORCE_STATE, NOTIFY_ALL } from "../src/world/world"
import { BOUNDS, blueprintOf } from "./helpers"
import type { FixtureTileData } from "./litematic"

const STONE = "minecraft:stone"
const GLASS = "minecraft:glass"
const SNOW = "minecraft:snow_block"
const SNOW_LAYER = "minecraft:snow[layers=1]"
const WALL_BANNER = "minecraft:white_wall_banner[facing=south]"
const WALL_SIGN = "minecraft:oak_wall_sign[facing=south,waterlogged=false]"
const BANNER = "minecraft:white_banner[rotation=0]"
const SIGN = "minecraft:oak_sign[rotation=0,waterlogged=false]"
const TARGET = "minecraft:target[power=5]"
const TARGET_OFF = "minecraft:target[power=0]"
const BASE: Pos = [5, 65, 5]
const FRONT: Pos = [6, 65, 5]
const FAR: Pos = [7, 65, 5]
const WALL: Pos = [7, 65, 6]
const SWITCH: Pos = [4, 65, 5]
const PISTON = "minecraft:piston[extended=false,facing=east]"
const LEVER_OFF = "minecraft:lever[face=floor,facing=north,powered=false]"
const LEVER: [Pos, string][] = [
  [SWITCH, LEVER_OFF],
  [[4, 64, 5], STONE],
]
const FLIP = { id: "flip", type: "lever", at: SWITCH } as const
const wire = (east: string, west: string, power: number) =>
  `minecraft:redstone_wire[east=${east},north=none,power=${power},south=none,west=${west}]`

function loadWorld(cells: [Pos, string][], tiles?: [Pos, FixtureTileData][]) {
  const ruleset = createRuleset()
  return coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds: BOUNDS, placementOffset: [0, 0, 0] },
    decodeLitematic(blueprintOf(cells, tiles)),
  )
}

it.each([
  "minecraft:ladder[facing=south,waterlogged=false]",
  "minecraft:dead_brain_coral_wall_fan[facing=south,waterlogged=false]",
  WALL_BANNER,
  WALL_SIGN,
])("drops %s when a sticky piston pulls away its support", (state) => {
  const world = loadWorld([
    ...LEVER,
    [BASE, "minecraft:sticky_piston[extended=false,facing=east]"],
    [FAR, STONE],
    [WALL, state],
  ])
  world.entry(FLIP)
  for (let i = 0; i < 3; i++) world.step()
  expect(world.states.get(world.getState(WALL)).name).toBe(state)
  world.entry(FLIP)
  for (let i = 0; i < 3; i++) world.step()
  expect(world.getState(WALL)).toBe(AIR)
  expect(world.states.get(world.getState(FRONT)).name).toBe(STONE)
})

it.each([
  ["minecraft:ladder[facing=south,waterlogged=false]", GLASS],
  ["minecraft:dead_brain_coral_wall_fan[facing=south,waterlogged=false]", GLASS],
  [WALL_BANNER, SIGN],
  [WALL_SIGN, SIGN],
])("keeps %s on its vanilla support and ignores other sides", (state, support) => {
  const world = loadWorld([
    [FAR, STONE],
    [WALL, state],
    [[7, 64, 5], STONE],
  ])
  world.setBlockState(FAR, world.states.parse(support), NOTIFY_ALL)
  expect(world.states.get(world.getState(WALL)).name).toBe(state)
  world.setBlockState(FAR, AIR, FORCE_STATE)
  world.setBlockState([7, 65, 7], world.states.parse(STONE), NOTIFY_ALL)
  expect(world.states.get(world.getState(WALL)).name).toBe(state)
  world.setBlockState(FAR, world.states.parse(LEVER_OFF), NOTIFY_ALL)
  expect(world.getState(WALL)).toBe(AIR)
})

it.each([BANNER, SIGN])("drops %s when its base becomes non-solid", (state) => {
  const base: Pos = [7, 64, 6]
  const world = loadWorld([
    [base, STONE],
    [[7, 63, 6], STONE],
    [WALL, state],
  ])
  world.setBlockState(base, world.states.parse(LEVER_OFF), NOTIFY_ALL)
  expect(world.getState(WALL)).toBe(AIR)
})

it("keeps carpet on the virtual floor but not over air inside the domain", () => {
  const floor: Pos = [5, BOUNDS.min[1], 5]
  const world = loadWorld([[floor, "minecraft:white_carpet"]])
  const carpet = world.getState(floor)
  const { canPlaceAt } = world.states.typeOf(carpet).behavior
  expect(canPlaceAt?.(world, floor, carpet)).toBe(true)
  world.setBlockState([6, floor[1], 5], world.states.parse(STONE), NOTIFY_ALL)
  expect(world.getState(floor)).toBe(carpet)
  expect(canPlaceAt?.(world, BASE, carpet)).toBe(false)
})

it.each([
  [STONE, SNOW_LAYER],
  ["minecraft:packed_ice", "minecraft:air"],
  ["minecraft:barrier", "minecraft:air"],
  ["minecraft:soul_sand", SNOW_LAYER],
  ["minecraft:honey_block", SNOW_LAYER],
  ["minecraft:mud", SNOW_LAYER],
  ["minecraft:snow[layers=8]", SNOW_LAYER],
  ["minecraft:snow[layers=7]", "minecraft:air"],
  ["minecraft:stone_slab[type=bottom,waterlogged=false]", "minecraft:air"],
  ["minecraft:stone_slab[type=top,waterlogged=false]", SNOW_LAYER],
  ["minecraft:oak_leaves[distance=7,persistent=true,waterlogged=false]", SNOW_LAYER],
])("updates a snow layer on %s to %s when a side neighbor changes", (support, expected) => {
  const world = loadWorld([
    [[5, 63, 5], STONE],
    [[5, 64, 5], support],
    [BASE, SNOW_LAYER],
  ])
  world.setBlockState(FRONT, world.states.parse(STONE), NOTIFY_ALL)
  expect(world.states.get(world.getState(BASE)).name).toBe(expected)
})

it("drops a snow layer when its support is removed", () => {
  const below: Pos = [5, 64, 5]
  const world = loadWorld([
    [below, STONE],
    [BASE, SNOW_LAYER],
  ])
  world.setBlockState(below, AIR, NOTIFY_ALL)
  expect(world.getState(BASE)).toBe(AIR)
})

it.each([
  [BANNER, "minecraft:banner"],
  [WALL_BANNER, "minecraft:banner"],
  [SIGN, "minecraft:sign"],
  [WALL_SIGN, "minecraft:sign"],
  ["minecraft:ender_chest[facing=north,waterlogged=false]", "minecraft:ender_chest"],
])("imports the block entity for %s, which a piston cannot push", (state, id) => {
  const world = loadWorld(
    [...LEVER, [BASE, PISTON], [FRONT, state], [[6, 64, 5], STONE], [[6, 65, 4], STONE]],
    [[FRONT, { id, CustomName: '{"text":"imported"}' }]],
  )
  world.entry(FLIP)
  world.step()
  expect(world.states.get(world.getState(BASE)).name).toBe(PISTON)
  expect(world.states.get(world.getState(FRONT)).name).toBe(state)
  expect(world.getState(FAR)).toBe(AIR)
})

it("resets power only when a target is newly added with no queued tick", () => {
  const world = loadWorld([[[7, 64, 5], STONE]])
  world.setBlockState(FAR, world.states.parse(TARGET), NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe(TARGET_OFF)
  world.setBlockState(FAR, world.states.parse(TARGET), NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe(TARGET)
})

it("keeps a newly added target powered until its queued tick and connects wire to it", () => {
  const world = loadWorld([
    [FRONT, wire("none", "none", 0)],
    [[6, 64, 5], STONE],
  ])
  const state = world.states.parse(TARGET)
  world.scheduleBlockTick(FAR, world.states.typeOf(state), 1)
  world.setBlockState(FAR, state, NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe(TARGET)
  expect(world.states.get(world.getState(FRONT)).name).toBe(wire("side", "side", 5))
  expect(receivedStrongPower(world, [8, 65, 5])).toBe(0)
  world.step()
  expect(world.states.get(world.getState(FAR)).name).toBe(TARGET_OFF)
  expect(world.states.get(world.getState(FRONT)).name).toBe(wire("side", "side", 0))
})

it("toggles podzol's snowy state as the snow block above comes and goes", () => {
  const above: Pos = [7, 66, 5]
  const bare = "minecraft:podzol[snowy=false]"
  const world = loadWorld([[FAR, bare]])
  world.setBlockState(FRONT, world.states.parse(SNOW), NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe(bare)
  world.setBlockState(above, world.states.parse(SNOW), NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe("minecraft:podzol[snowy=true]")
  world.setBlockState(above, AIR, NOTIFY_ALL)
  expect(world.states.get(world.getState(FAR)).name).toBe(bare)
})

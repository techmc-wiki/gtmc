import { dropStacks } from "../entity/drop"
import type { Box, FluidState } from "../entity/types"
import type { Dir, Fluid, Pos } from "../wire"
import { offset, OFFSET, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL, NOTIFY_LISTENERS } from "../world/world"
import { MaterialField, MaterialFlag } from "./materials"
import { HORIZONTAL } from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type RuleWorld,
  type StateDef,
  type StateId,
} from "./registry"

/** `WaterFluid#getTickRate`. */
const TICK_RATE = 5

export function fluidOf([level, falling]: FluidState): Fluid {
  return level === 8 && !falling ? "minecraft:water" : "minecraft:flowing_water"
}

/**
 * The `Waterloggable` host prologue of `getStateForNeighborUpdate`. Call it where the vanilla
 * block calls `scheduleFluidTick`: the position relative to its other checks decides the
 * sub-tick order.
 */
export function scheduleWaterloggedTick(w: RuleWorld, pos: Pos, state: StateId): void {
  if (w.states.get(state).material[MaterialField.flags] & MaterialFlag.waterlogged) {
    w.scheduleFluidTick(pos, "minecraft:water", TICK_RATE)
  }
}

const WATER = "minecraft:water"
const FLOWING_WATER = "minecraft:flowing_water"
const STILL: FluidState = [8, false]
const FALLING: FluidState = [8, true]
const NO_HOLE = 1000
const FLOW_SPEED = 4
const EPSILON = 1e-7
const ORIGIN: Pos = [0, 0, 0]
const FAR = [3, 4, 5] as const

/** `WaterFluid#toBlockState`. */
function waterBlockState(w: RuleWorld, fluid: FluidState | null): StateId {
  if (fluid === null) return AIR
  const [level, falling] = fluid
  return w.states.parse(`minecraft:water[level=${8 - level + (falling ? 8 : 0)}]`)
}

function isMatchingAndStill(fluid: FluidState | null): boolean {
  return fluid !== null && fluidOf(fluid) === WATER
}

function stateAt(w: RuleWorld, pos: Pos): StateDef {
  return w.states.get(w.getState(pos))
}

type FaceRect = readonly [minU: number, minV: number, maxU: number, maxV: number]

function coversSquare(rects: readonly FaceRect[]): boolean {
  for (let u = 0; u < 1 - EPSILON;) {
    let nextU = 1
    for (const [minU, , maxU] of rects) {
      if (minU > u + EPSILON) nextU = Math.min(nextU, minU)
      if (maxU > u + EPSILON) nextU = Math.min(nextU, maxU)
    }
    for (let v = 0; v < 1 - EPSILON;) {
      let nextV = v
      for (const [minU, minV, maxU, maxV] of rects) {
        if (minU <= u + EPSILON && maxU >= nextU - EPSILON && minV <= v + EPSILON) {
          nextV = Math.max(nextV, maxV)
        }
      }
      if (nextV <= v) return false
      v = nextV
    }
    u = nextU
  }
  return true
}

/** `VoxelShapes.adjacentSidesCoverSquare` slices each shape at its occupied extreme. */
function receivesFlow(
  w: RuleWorld,
  pos: Pos,
  state: StateDef,
  dir: Dir,
  fromPos: Pos,
  from: StateDef,
): boolean {
  const [dx, dy, dz] = OFFSET[dir]
  const axis = dx !== 0 ? 0 : dy !== 0 ? 1 : 2
  const u = axis === 0 ? 1 : 0
  const v = axis === 2 ? 1 : 2
  const positive = dx + dy + dz > 0
  const moving = state.type.id === "minecraft:moving_piston"
  const fromMoving = from.type.id === "minecraft:moving_piston"
  const shape = moving ? w.collisionBoxes(pos, null) : state.material[MaterialField.collision]
  const fromBoxes = fromMoving
    ? w.collisionBoxes(fromPos, null)
    : from.material[MaterialField.collision]
  if (shape.length === 0 && fromBoxes.length === 0) return true
  const rects: FaceRect[] = []
  function addFace(boxes: readonly Box[], origin: Pos, high: boolean): boolean {
    const end = high ? FAR[axis] : axis
    const edge = origin[axis] + (high ? 1 : 0)
    if (boxes.some((box) => (high ? box[end] - edge : edge - box[end]) > EPSILON)) return false
    for (const box of boxes) {
      if (Math.abs(box[end] - edge) > EPSILON) continue
      const minU = box[u] - origin[u]
      const minV = box[v] - origin[v]
      const maxU = box[FAR[u]] - origin[u]
      const maxV = box[FAR[v]] - origin[v]
      if (minU <= EPSILON && minV <= EPSILON && maxU >= 1 - EPSILON && maxV >= 1 - EPSILON) {
        return true
      }
      rects.push([minU, minV, maxU, maxV])
    }
    return false
  }
  return (
    !addFace(shape, moving ? pos : ORIGIN, positive) &&
    !addFace(fromBoxes, fromMoving ? fromPos : ORIGIN, !positive) &&
    !coversSquare(rects)
  )
}

/** `FlowableFluid#getUpdatedState`; water source conversion is enabled. */
function getUpdatedState(w: RuleWorld, pos: Pos, state: StateDef): FluidState | null {
  let level = 0
  let sources = 0
  for (const dir of HORIZONTAL) {
    const fromPos = offset(pos, dir)
    const from = stateAt(w, fromPos)
    const fluid = from.material[MaterialField.fluid]
    if (fluid !== null && receivesFlow(w, pos, state, dir, fromPos, from)) {
      if (isMatchingAndStill(fluid)) sources++
      level = Math.max(level, fluid[0])
    }
  }
  if (sources >= 2) {
    const below = stateAt(w, offset(pos, "down")).material
    if (
      below[MaterialField.flags] & MaterialFlag.solid ||
      isMatchingAndStill(below[MaterialField.fluid])
    ) {
      return STILL
    }
  }
  const abovePos = offset(pos, "up")
  const above = stateAt(w, abovePos)
  if (
    above.material[MaterialField.fluid] !== null &&
    receivesFlow(w, pos, state, "up", abovePos, above)
  ) {
    return FALLING
  }
  return level > 1 ? [level - 1, false] : null
}

/** `FlowableFluid#canFill`, including `Waterloggable` and `SlabBlock#canFillWithFluid`. */
function canFill(state: StateDef, fluid: Fluid | null): boolean {
  const flags = state.material[MaterialField.flags]
  const { id } = state.type
  if (flags & MaterialFlag.waterloggable) {
    return (
      fluid === WATER &&
      !(flags & MaterialFlag.waterlogged) &&
      !(id.endsWith("_slab") && state.props.type === "double")
    )
  }
  return (
    !(flags & MaterialFlag.blocksMovement) &&
    !id.endsWith("_door") &&
    !id.endsWith("_sign") &&
    id !== "minecraft:ladder" &&
    id !== "minecraft:sugar_cane" &&
    id !== "minecraft:bubble_column" &&
    id !== "minecraft:nether_portal" &&
    id !== "minecraft:end_portal" &&
    id !== "minecraft:end_gateway" &&
    id !== "minecraft:structure_void"
  )
}

function canFlowThrough(
  w: RuleWorld,
  fluid: Fluid | null,
  pos: Pos,
  state: StateDef,
  dir: Dir,
  toPos: Pos,
  to: StateDef,
): boolean {
  return (
    !isMatchingAndStill(to.material[MaterialField.fluid]) &&
    receivesFlow(w, pos, state, dir, toPos, to) &&
    canFill(to, fluid)
  )
}

function canFlowDownTo(
  w: RuleWorld,
  fluid: Fluid | null,
  pos: Pos,
  state: StateDef,
  toPos: Pos,
  to: StateDef,
): boolean {
  return (
    receivesFlow(w, pos, state, "down", toPos, to) &&
    (to.material[MaterialField.fluid] !== null || canFill(to, fluid))
  )
}

function canFlow(
  w: RuleWorld,
  fluid: Fluid | null,
  pos: Pos,
  state: StateDef,
  dir: Dir,
  toPos: Pos,
  to: StateDef,
): boolean {
  // Empty fluid is replaceable; water only permits a non-water fluid from above.
  return (
    (to.material[MaterialField.fluid] === null || (dir === "down" && fluid === null)) &&
    receivesFlow(w, pos, state, dir, toPos, to) &&
    canFill(to, fluid)
  )
}

/** `FlowableFluid#flow`; `canFlow` has already rejected double slabs. */
function flow(w: RuleWorld, pos: Pos, state: StateDef, fluid: FluidState | null): void {
  const flags = state.material[MaterialField.flags]
  if (flags & MaterialFlag.waterloggable) {
    if (flags & MaterialFlag.waterlogged || !isMatchingAndStill(fluid)) return
    const wet = w.states.with(state.id, "waterlogged", "true")
    if (
      (state.type.id === "minecraft:candle" || state.type.id.endsWith("_candle")) &&
      state.props.lit === "true"
    ) {
      // `AbstractCandleBlock#extinguish`: NOTIFY_ALL | REDRAW_ON_MAIN_THREAD.
      w.setBlockState(pos, w.states.with(wet, "lit", "false"), 11)
    } else {
      w.setBlockState(pos, wet, NOTIFY_ALL)
    }
    w.scheduleFluidTick(pos, WATER, TICK_RATE)
  } else {
    if (!(flags & MaterialFlag.air)) dropStacks(w, pos, state.id)
    w.setBlockState(pos, waterBlockState(w, fluid), NOTIFY_ALL)
  }
}

/** `FlowableFluid#getSpread` and its per-search state and hole caches. */
function getSpread(w: RuleWorld, pos: Pos, state: StateDef): ReadonlyMap<Dir, FluidState | null> {
  const spread = new Map<Dir, FluidState | null>()
  const states = new Map<number, StateDef>()
  const holes = new Map<number, boolean>()
  const keyOf = (at: Pos) => ((at[0] - pos[0] + 128) << 8) | (at[2] - pos[2] + 128)
  function cachedState(at: Pos, key: number): StateDef {
    const cached = states.get(key)
    if (cached !== undefined) return cached
    const near = stateAt(w, at)
    states.set(key, near)
    return near
  }
  function isHole(at: Pos, near: StateDef, key: number): boolean {
    const cached = holes.get(key)
    if (cached !== undefined) return cached
    const below = offset(at, "down")
    const hole = canFlowDownTo(w, FLOWING_WATER, at, near, below, stateAt(w, below))
    holes.set(key, hole)
    return hole
  }
  function getFlowSpeedBetween(at: Pos, depth: number, back: Dir, near: StateDef): number {
    let best = NO_HOLE
    for (const dir of HORIZONTAL) {
      if (dir === back) continue
      const next = offset(at, dir)
      const key = keyOf(next)
      const nextState = cachedState(next, key)
      if (!canFlowThrough(w, FLOWING_WATER, at, near, dir, next, nextState)) continue
      if (isHole(next, nextState, key)) return depth
      if (depth < FLOW_SPEED) {
        best = Math.min(best, getFlowSpeedBetween(next, depth + 1, OPPOSITE[dir], nextState))
      }
    }
    return best
  }
  let best = NO_HOLE
  for (const dir of HORIZONTAL) {
    const next = offset(pos, dir)
    const key = keyOf(next)
    const nextState = cachedState(next, key)
    const fluid = getUpdatedState(w, next, nextState)
    if (
      !canFlowThrough(w, fluid === null ? null : fluidOf(fluid), pos, state, dir, next, nextState)
    ) {
      continue
    }
    const distance = isHole(next, nextState, key)
      ? 0
      : getFlowSpeedBetween(next, 1, OPPOSITE[dir], nextState)
    if (distance < best) spread.clear()
    if (distance <= best) {
      spread.set(dir, fluid)
      best = distance
    }
  }
  return spread
}

const SPREAD_WRITE_ORDER = ["north", "south", "west", "east"] as const

function flowToSides(w: RuleWorld, pos: Pos, state: StateDef, fluid: FluidState): void {
  if (fluid[0] <= 1 && !fluid[1]) return
  const spread = getSpread(w, pos, state)
  // Vanilla scores in horizontal order but writes in EnumMap (Direction ordinal) order.
  for (const dir of SPREAD_WRITE_ORDER) {
    const incoming = spread.get(dir)
    if (incoming === undefined) continue
    const next = offset(pos, dir)
    const nextState = stateAt(w, next)
    if (
      canFlow(w, incoming === null ? null : fluidOf(incoming), pos, state, dir, next, nextState)
    ) {
      flow(w, next, nextState, incoming)
    }
  }
}

function countNeighboringSources(w: RuleWorld, pos: Pos): number {
  let sources = 0
  for (const dir of HORIZONTAL) if (isMatchingAndStill(w.fluidAt(offset(pos, dir)))) sources++
  return sources
}

function tryFlow(w: RuleWorld, pos: Pos, fluid: FluidState): void {
  const state = stateAt(w, pos)
  const below = offset(pos, "down")
  const belowState = stateAt(w, below)
  const next = getUpdatedState(w, below, belowState)
  const type = next === null ? null : fluidOf(next)
  if (canFlow(w, type, pos, state, "down", below, belowState)) {
    flow(w, below, belowState, next)
    if (countNeighboringSources(w, pos) >= 3) flowToSides(w, pos, state, fluid)
  } else if (isMatchingAndStill(fluid) || !canFlowDownTo(w, type, pos, state, below, belowState)) {
    flowToSides(w, pos, state, fluid)
  }
}

/** `FlowableFluid#onScheduledTick` for the water at `pos`; the caller matched the exact fluid. */
export function waterTick(w: RuleWorld, pos: Pos, fluid: FluidState): void {
  if (!isMatchingAndStill(fluid)) {
    const next = getUpdatedState(w, pos, stateAt(w, pos))
    if (next === null) {
      w.setBlockState(pos, AIR, NOTIFY_ALL)
      return
    }
    if (next[0] !== fluid[0] || next[1] !== fluid[1]) {
      fluid = next
      const state = waterBlockState(w, fluid)
      w.setBlockState(pos, state, NOTIFY_LISTENERS)
      w.scheduleFluidTick(pos, fluidOf(fluid), TICK_RATE)
      w.updateNeighborsAlways(pos, w.states.typeOf(state))
    }
  }
  tryFlow(w, pos, fluid)
}

function scheduleWaterTick(w: RuleWorld, pos: Pos, state: StateId): void {
  w.scheduleFluidTick(pos, w.states.prop(state, "level") === "0" ? WATER : FLOWING_WATER, TICK_RATE)
}

/** `FluidBlock` for water. `receiveNeighborFluids` only does work for lava. */
export const water: BlockTypeDef = {
  id: WATER,
  behavior: {
    onBlockAdded: scheduleWaterTick,
    neighborUpdate: scheduleWaterTick,
    getStateForNeighborUpdate(w, pos, state, _direction, neighborState) {
      if (
        w.states.prop(state, "level") === "0" ||
        isMatchingAndStill(w.states.get(neighborState).material[MaterialField.fluid])
      ) {
        scheduleWaterTick(w, pos, state)
      }
      return state
    },
  },
}

const waterloggedNeighbor: BlockBehavior = {
  getStateForNeighborUpdate(w, pos, state) {
    scheduleWaterloggedTick(w, pos, state)
    return state
  },
}

export const waterloggableBlocks: BlockTypeDef[] = [
  "chain",
  "light",
  "candle",
  "black_candle",
  "blue_candle",
  "brown_candle",
  "cyan_candle",
  "gray_candle",
  "green_candle",
  "light_blue_candle",
  "light_gray_candle",
  "lime_candle",
  "magenta_candle",
  "orange_candle",
  "pink_candle",
  "purple_candle",
  "red_candle",
  "white_candle",
  "yellow_candle",
  "acacia_slab",
  "andesite_slab",
  "bamboo_mosaic_slab",
  "bamboo_slab",
  "birch_slab",
  "blackstone_slab",
  "brick_slab",
  "cherry_slab",
  "cobbled_deepslate_slab",
  "cobblestone_slab",
  "crimson_slab",
  "cut_red_sandstone_slab",
  "cut_sandstone_slab",
  "dark_oak_slab",
  "dark_prismarine_slab",
  "deepslate_brick_slab",
  "deepslate_tile_slab",
  "diorite_slab",
  "end_stone_brick_slab",
  "granite_slab",
  "jungle_slab",
  "mangrove_slab",
  "mossy_cobblestone_slab",
  "mossy_stone_brick_slab",
  "mud_brick_slab",
  "nether_brick_slab",
  "oak_slab",
  "oxidized_cut_copper_slab",
  "petrified_oak_slab",
  "polished_andesite_slab",
  "polished_blackstone_brick_slab",
  "polished_blackstone_slab",
  "polished_deepslate_slab",
  "polished_diorite_slab",
  "polished_granite_slab",
  "prismarine_brick_slab",
  "prismarine_slab",
  "purpur_slab",
  "quartz_slab",
  "red_nether_brick_slab",
  "red_sandstone_slab",
  "sandstone_slab",
  "smooth_quartz_slab",
  "smooth_red_sandstone_slab",
  "smooth_sandstone_slab",
  "smooth_stone_slab",
  "spruce_slab",
  "stone_brick_slab",
  "stone_slab",
  "warped_slab",
  "waxed_cut_copper_slab",
  "waxed_exposed_cut_copper_slab",
  "waxed_oxidized_cut_copper_slab",
  "waxed_weathered_cut_copper_slab",
].map((id) => ({ id: `minecraft:${id}`, behavior: waterloggedNeighbor }))

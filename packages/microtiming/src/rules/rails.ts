import { dropStacks } from "../entity/drop"
import type { Box } from "../entity/types"
import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { comparatorFullness } from "./inventory"
import { isReceivingPower } from "./redstone"
import type { BlockBehavior, BlockType, BlockTypeDef, RuleWorld, StateId } from "./registry"
import { scheduleWaterloggedTick } from "./water"

interface RailShape {
  /** Direction searched first by `PoweredRailBlock#updateBlockState`. */
  readonly first: "west" | "south"
  readonly rise?: Dir
}

const SHAPES: Record<string, RailShape> = {
  east_west: { first: "west" },
  north_south: { first: "south" },
  ascending_east: { first: "west", rise: "east" },
  ascending_west: { first: "west", rise: "west" },
  ascending_north: { first: "south", rise: "north" },
  ascending_south: { first: "south", rise: "south" },
}

const shapeOf = (w: RuleWorld, state: StateId) => SHAPES[w.states.prop(state, "shape")]!
const powered = (w: RuleWorld, state: StateId) => w.states.prop(state, "powered") === "true"

function hasSupport(w: RuleWorld, pos: Pos, shape: RailShape): boolean {
  return w.hasTopRim(offset(pos, "down")) && (!shape.rise || w.hasTopRim(offset(pos, shape.rise)))
}

/** `PoweredRailBlock#isPoweredByOtherRails`: try the next cell, then below it unless climbing. */
function search(
  w: RuleWorld,
  pos: Pos,
  type: BlockType,
  shape: RailShape,
  dir: Dir,
  distance: number,
): boolean {
  if (distance >= 8) return false

  const next = offset(pos, dir)
  const climbing = dir === shape.rise
  if (climbing) next[1]++
  return (
    poweredRailAt(w, next, type, shape.first, dir, distance) ||
    (!climbing && poweredRailAt(w, offset(next, "down"), type, shape.first, dir, distance))
  )
}

function poweredRailAt(
  w: RuleWorld,
  pos: Pos,
  type: BlockType,
  axis: RailShape["first"],
  dir: Dir,
  distance: number,
): boolean {
  const state = w.getState(pos)
  if (w.states.typeOf(state) !== type) return false
  const shape = shapeOf(w, state)
  return (
    shape.first === axis &&
    powered(w, state) &&
    (isReceivingPower(w, pos) || search(w, pos, type, shape, dir, distance + 1))
  )
}

function shouldPower(w: RuleWorld, pos: Pos, state: StateId, shape: RailShape): boolean {
  if (isReceivingPower(w, pos)) return true
  const type = w.states.typeOf(state)
  return (
    search(w, pos, type, shape, shape.first, 0) ||
    search(w, pos, type, shape, OPPOSITE[shape.first], 0)
  )
}

/** `AbstractRailBlock#getStateForNeighborUpdate`, inherited by all rail types. */
function railNeighborState(w: RuleWorld, pos: Pos, state: StateId): StateId {
  scheduleWaterloggedTick(w, pos, state)
  return state
}

/**
 * `AbstractRailBlock#updateCurves` for the straight-only rails. The `RailPlacementHelper` shape
 * and connection pass is not simulated: the rail keeps its shape and its neighbors keep theirs.
 */
function updateCurves(w: RuleWorld, pos: Pos, state: StateId, moved: boolean): void {
  w.updateNeighborWithState(state, pos, w.states.typeOf(state), pos, moved)
}

const behavior: BlockBehavior = {
  getStateForNeighborUpdate: railNeighborState,
  checkCold(w, pos, state) {
    const shape = shapeOf(w, state)
    if (!hasSupport(w, pos, shape)) return "rail has no support"
    return powered(w, state) === shouldPower(w, pos, state, shape)
      ? null
      : "rail power is not settled"
  },
  neighborUpdate(w, pos, state, _sourceType, _sourcePos, notify) {
    const shape = shapeOf(w, state)
    if (!hasSupport(w, pos, shape)) {
      dropStacks(w, pos, state)
      w.removeBlock(pos, notify)
      return
    }
    const next = shouldPower(w, pos, state, shape)
    if (next === powered(w, state)) return

    w.setBlockState(pos, w.states.with(state, "powered", next ? "true" : "false"), NOTIFY_ALL)
    const type = w.states.typeOf(state)
    w.updateNeighborsAlways(offset(pos, "down"), type, "rail_power_changed")
    if (shape.rise) w.updateNeighborsAlways(offset(pos, "up"), type, "rail_power_changed")
  },
  onBlockAdded(w, pos, state, oldState, moved) {
    if (w.states.typeOf(state) !== w.states.typeOf(oldState)) updateCurves(w, pos, state, moved)
  },
  // `AbstractRailBlock#onStateReplaced` also runs on a same-block POWERED change.
  onStateReplaced(w, pos, state, _newState, moved) {
    if (moved) return
    const type = w.states.typeOf(state)
    if (shapeOf(w, state).rise) w.updateNeighborsAlways(offset(pos, "up"), type, "state_replaced")
    w.updateNeighborsAlways(pos, type, "state_replaced")
    w.updateNeighborsAlways(offset(pos, "down"), type, "state_replaced")
  },
}

const RAILS = ["minecart", "hopper_minecart"] as const
const STORAGE_CARTS = ["hopper_minecart"] as const

function detectionBox([x, y, z]: Pos): Box {
  return [x + 0.2, y, z + 0.2, x + 1 - 0.2, y + 1 - 0.2, z + 1 - 0.2]
}

function updateDetector(w: RuleWorld, pos: Pos, state: StateId): void {
  const below = offset(pos, "down")
  if (!w.hasTopRim(below)) return
  const type = w.states.typeOf(state)
  const active = w.entitiesInBox(detectionBox(pos), RAILS).length !== 0
  if (active !== powered(w, state)) {
    w.setBlockState(pos, w.states.with(state, "powered", String(active)), NOTIFY_ALL)
    const { first, rise } = shapeOf(w, state)
    const start = first === "south" ? "north" : first
    const neighbors: readonly Dir[] = [start, OPPOSITE[start]]
    for (const dir of neighbors) {
      const neighbor = offset(pos, dir)
      if (dir === rise) neighbor[1]++
      w.updateNeighbor(neighbor, w.states.typeOf(w.getState(neighbor)), pos)
    }
    w.updateNeighborsAlways(pos, type, "rail_power_changed")
    w.updateNeighborsAlways(below, type, "rail_power_changed")
  }
  if (active) w.scheduleBlockTick(pos, type, 20)
  w.updateComparators(pos, type)
}

const detector: BlockBehavior = {
  getStateForNeighborUpdate: railNeighborState,
  checkCold(w, pos, state) {
    return hasSupport(w, pos, shapeOf(w, state)) ? null : "rail has no support"
  },
  onBlockAdded(w, pos, state, oldState, moved) {
    if (w.states.typeOf(state) === w.states.typeOf(oldState)) return
    updateCurves(w, pos, state, moved)
    updateDetector(w, pos, state)
  },
  neighborUpdate(w, pos, state, _sourceType, _sourcePos, notify) {
    if (!hasSupport(w, pos, shapeOf(w, state))) {
      dropStacks(w, pos, state)
      w.removeBlock(pos, notify)
    }
  },
  onStateReplaced: behavior.onStateReplaced,
  onEntityCollision(w, pos, state) {
    if (!powered(w, state)) updateDetector(w, pos, state)
  },
  scheduledTick(w, pos, state) {
    if (powered(w, state)) updateDetector(w, pos, state)
  },
  weakPower: (w, _pos, state) => (powered(w, state) ? 15 : 0),
  strongPower: (w, _pos, state, dir) => (dir === "up" && powered(w, state) ? 15 : 0),
  comparatorOutput(w, pos, state) {
    if (!powered(w, state)) return 0
    const [cart] = w.entitiesInBox(detectionBox(pos), STORAGE_CARTS)
    return cart?.kind === "hopper_minecart" ? comparatorFullness(cart.items) : 0
  },
}

export const rails: BlockTypeDef[] = [
  { id: "minecraft:powered_rail", behavior },
  { id: "minecraft:activator_rail", behavior },
  { id: "minecraft:detector_rail", behavior: detector },
  {
    id: "minecraft:rail",
    behavior: {
      getStateForNeighborUpdate: railNeighborState,
      neighborUpdate(w, pos, state, _sourceType, _sourcePos, notify) {
        const rise = SHAPES[w.states.prop(state, "shape")]?.rise
        if (!w.hasTopRim(offset(pos, "down")) || (rise && !w.hasTopRim(offset(pos, rise)))) {
          dropStacks(w, pos, state)
          w.removeBlock(pos, notify)
        }
      },
      onStateReplaced(w, pos, state, _newState, moved) {
        if (!moved && SHAPES[w.states.prop(state, "shape")]?.rise) {
          w.updateNeighborsAlways(offset(pos, "up"), w.states.typeOf(state), "state_replaced")
        }
      },
    },
  },
]

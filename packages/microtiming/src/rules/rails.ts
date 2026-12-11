import { dropStacks } from "../entity/drop"
import type { Box } from "../entity/types"
import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { comparatorFullness } from "./inventory"
import { MaterialField, MaterialFlag } from "./materials"
import { isReceivingPower } from "./redstone"
import type { BlockBehavior, BlockType, BlockTypeDef, RuleWorld, StateId } from "./registry"
import { scheduleWaterloggedTick } from "./water"

interface RailShape {
  readonly ends: readonly [Dir, Dir]
  readonly rise?: Dir
}

const SHAPES: Record<string, RailShape> = {
  east_west: { ends: ["west", "east"] },
  north_south: { ends: ["north", "south"] },
  ascending_east: { ends: ["west", "east"], rise: "east" },
  ascending_west: { ends: ["west", "east"], rise: "west" },
  ascending_north: { ends: ["north", "south"], rise: "north" },
  ascending_south: { ends: ["north", "south"], rise: "south" },
  south_east: { ends: ["east", "south"] },
  south_west: { ends: ["west", "south"] },
  north_west: { ends: ["west", "north"] },
  north_east: { ends: ["east", "north"] },
}

// Every vanilla rail state's shape is listed above.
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
    poweredRailAt(w, next, type, shape.ends[0], dir, distance) ||
    (!climbing && poweredRailAt(w, offset(next, "down"), type, shape.ends[0], dir, distance))
  )
}

function poweredRailAt(
  w: RuleWorld,
  pos: Pos,
  type: BlockType,
  axis: Dir,
  dir: Dir,
  distance: number,
): boolean {
  const state = w.getState(pos)
  if (w.states.typeOf(state) !== type) return false
  const shape = shapeOf(w, state)
  return (
    shape.ends[0] === axis &&
    powered(w, state) &&
    (isReceivingPower(w, pos) || search(w, pos, type, shape, dir, distance + 1))
  )
}

function shouldPower(w: RuleWorld, pos: Pos, state: StateId, shape: RailShape): boolean {
  if (isReceivingPower(w, pos)) return true
  const type = w.states.typeOf(state)
  // PoweredRailBlock searches south before north and west before east.
  const first = shape.ends[0] === "north" ? "south" : "west"
  return search(w, pos, type, shape, first, 0) || search(w, pos, type, shape, OPPOSITE[first], 0)
}

/** `AbstractRailBlock#getStateForNeighborUpdate`, inherited by all rail types. */
function railNeighborState(w: RuleWorld, pos: Pos, state: StateId): StateId {
  scheduleWaterloggedTick(w, pos, state)
  return state
}

const railTypes: ReadonlySet<string> = new Set([
  "minecraft:rail",
  "minecraft:powered_rail",
  "minecraft:detector_rail",
  "minecraft:activator_rail",
])
const horizontal = ["north", "south", "west", "east"] as const

function isRail(w: RuleWorld, pos: Pos): boolean {
  return railTypes.has(w.states.typeOf(w.getState(pos)).id)
}

function neighborPositions(pos: Pos, { ends, rise }: RailShape): Pos[] {
  return ends.map((dir) => {
    const tip = offset(pos, dir)
    if (dir === rise) tip[1]++
    return tip
  })
}

function getNeighboringRail(w: RuleWorld, pos: Pos): Pos | undefined {
  if (isRail(w, pos)) return pos
  const above = offset(pos, "up")
  if (isRail(w, above)) return above
  const below = offset(pos, "down")
  if (isRail(w, below)) return below
}

function isNeighbor(neighbors: readonly Pos[], [x, , z]: Pos): boolean {
  return neighbors.some((neighbor) => neighbor[0] === x && neighbor[2] === z)
}

// The powered order prefers north over south and west over east. Unpowered reverses both.
function curve(
  north: boolean,
  south: boolean,
  west: boolean,
  east: boolean,
  receivingPower: boolean,
) {
  const row = (receivingPower ? north : !south) ? "north" : "south"
  const column = (receivingPower ? west : !east) ? "west" : "east"
  return `${row}_${column}`
}

/** Vanilla `RailPlacementHelper`, including the ordered pass over the chosen endpoints. */
class RailPlacementHelper {
  readonly forbidCurves: boolean
  private neighbors: Pos[]

  constructor(
    private w: RuleWorld,
    private pos: Pos,
    private state: StateId,
  ) {
    this.forbidCurves = w.states.typeOf(state).id !== "minecraft:rail"
    this.neighbors = neighborPositions(pos, shapeOf(w, state))
  }

  private updateNeighborPositions() {
    let count = 0
    for (const neighbor of this.neighbors) {
      const actual = getNeighboringRail(this.w, neighbor)
      if (
        actual &&
        isNeighbor(neighborPositions(actual, shapeOf(this.w, this.w.getState(actual))), this.pos)
      ) {
        this.neighbors[count++] = actual
      }
    }
    this.neighbors.length = count
  }

  private canConnect(pos: Pos): boolean {
    return isNeighbor(this.neighbors, pos) || this.neighbors.length !== 2
  }

  private connectableRail(pos: Pos): RailPlacementHelper | undefined {
    const actual = getNeighboringRail(this.w, pos)
    if (!actual) return
    const rail = new RailPlacementHelper(this.w, actual, this.w.getState(actual))
    rail.updateNeighborPositions()
    if (rail.canConnect(this.pos)) return rail
  }

  getNeighborCount(): number {
    let count = 0
    for (const dir of horizontal) {
      if (getNeighboringRail(this.w, offset(this.pos, dir))) count++
    }
    return count
  }

  private ascend(shape: string): string {
    const railAbove = (dir: Dir) => isRail(this.w, offset(offset(this.pos, dir), "up"))
    if (shape === "north_south") {
      if (railAbove("south")) return "ascending_south"
      if (railAbove("north")) return "ascending_north"
    } else if (shape === "east_west") {
      if (railAbove("west")) return "ascending_west"
      if (railAbove("east")) return "ascending_east"
    }
    return shape
  }

  private computeRailShape(pos: Pos) {
    this.neighbors.push(pos)
    const adjacent = (dir: Dir) => isNeighbor(this.neighbors, offset(this.pos, dir))
    const north = adjacent("north")
    const south = adjacent("south")
    const west = adjacent("west")
    const east = adjacent("east")
    let shape = west || east ? "east_west" : "north_south"
    if (!this.forbidCurves && north !== south && west !== east) {
      shape = curve(north, south, west, east, false)
    }
    this.w.setBlockState(
      this.pos,
      this.w.states.with(this.state, "shape", this.ascend(shape)),
      NOTIFY_ALL,
    )
  }

  updateBlockState(receivingPower: boolean, forceUpdate: boolean, shape: string): StateId {
    const north = !!this.connectableRail(offset(this.pos, "north"))
    const south = !!this.connectableRail(offset(this.pos, "south"))
    const west = !!this.connectableRail(offset(this.pos, "west"))
    const east = !!this.connectableRail(offset(this.pos, "east"))
    const northSouth = north || south
    const eastWest = west || east
    let next = shape
    if (northSouth && eastWest && !this.forbidCurves) {
      next = curve(north, south, west, east, receivingPower)
    } else if (northSouth && !eastWest) next = "north_south"
    else if (eastWest && !northSouth) next = "east_west"

    if (northSouth || eastWest) next = this.ascend(next)
    this.state = this.w.states.with(this.state, "shape", next)
    this.neighbors = neighborPositions(this.pos, shapeOf(this.w, this.state))
    if (forceUpdate || this.w.getState(this.pos) !== this.state) {
      this.w.setBlockState(this.pos, this.state, NOTIFY_ALL)
      for (const neighbor of this.neighbors) {
        this.connectableRail(neighbor)?.computeRailShape(this.pos)
      }
    }
    return this.state
  }
}

/** `AbstractRailBlock#updateCurves`: reshape on addition, then notify straight-only rails. */
function updateCurves(w: RuleWorld, pos: Pos, state: StateId, moved: boolean): StateId {
  const rail = new RailPlacementHelper(w, pos, state)
  const next = rail.updateBlockState(isReceivingPower(w, pos), true, w.states.prop(state, "shape"))
  if (rail.forbidCurves) w.updateNeighborWithState(next, pos, w.states.typeOf(next), pos, moved)
  return next
}

const behavior: BlockBehavior = {
  getStateForNeighborUpdate: railNeighborState,
  checkCold(w, pos, state) {
    return hasSupport(w, pos, shapeOf(w, state)) ? null : "rail has no support"
  },
  neighborUpdate(w, pos, state, _sourceType, _sourcePos, notify) {
    const type = w.states.typeOf(state)
    if (w.states.typeOf(w.getState(pos)) !== type) return
    const shape = shapeOf(w, state)
    if (!hasSupport(w, pos, shape)) {
      dropStacks(w, pos, state)
      w.removeBlock(pos, notify)
      return
    }
    const next = shouldPower(w, pos, state, shape)
    if (next === powered(w, state)) return

    w.setBlockState(pos, w.states.with(state, "powered", next ? "true" : "false"), NOTIFY_ALL)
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
    for (const neighbor of neighborPositions(pos, shapeOf(w, state))) {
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
    updateDetector(w, pos, updateCurves(w, pos, state, moved))
  },
  neighborUpdate(w, pos, state, _sourceType, _sourcePos, notify) {
    if (w.states.typeOf(w.getState(pos)) !== w.states.typeOf(state)) return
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
      onBlockAdded: behavior.onBlockAdded,
      neighborUpdate(w, pos, state, sourceType, _sourcePos, notify) {
        if (w.states.typeOf(w.getState(pos)) !== w.states.typeOf(state)) return
        if (!hasSupport(w, pos, shapeOf(w, state))) {
          dropStacks(w, pos, state)
          w.removeBlock(pos, notify)
          return
        }
        const source = w.states.get(w.states.defaultState(sourceType))
        if (source.material[MaterialField.flags] & MaterialFlag.emitsPower) {
          const rail = new RailPlacementHelper(w, pos, state)
          if (rail.getNeighborCount() === 3) {
            rail.updateBlockState(isReceivingPower(w, pos), false, w.states.prop(state, "shape"))
          }
        }
      },
      onStateReplaced(w, pos, state, _newState, moved) {
        if (!moved && shapeOf(w, state).rise) {
          w.updateNeighborsAlways(offset(pos, "up"), w.states.typeOf(state), "state_replaced")
        }
      },
    },
  },
]

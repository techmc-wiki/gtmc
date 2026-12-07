import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_LISTENERS } from "../world/world"
import { OBSERVER, REPEATER, THIN } from "./gates"
import { HORIZONTAL, receivedPower, REDSTONE_WIRE, VALUES_ORDER } from "./redstone"
import type { BlockBehavior, BlockType, BlockTypeDef, RuleWorld, StateId } from "./registry"

type Connection = "none" | "side" | "up"

/**
 * `RedstoneWireBlock#wiresGivePower`. Vanilla keeps it on the single block instance, so it is
 * global to every wire while one wire reads its received power.
 */
let wiresGivePower = true

const typeId = (w: RuleWorld, state: StateId) => w.states.typeOf(state).id
const isWire = (w: RuleWorld, state: StateId) => typeId(w, state) === REDSTONE_WIRE
const isSolid = (w: RuleWorld, state: StateId) => w.states.typeOf(state).material.solidBlock
const connection = (w: RuleWorld, state: StateId, dir: Dir) =>
  w.states.prop(state, dir) as Connection
const isConnected = (c: Connection) => c !== "none"
const powerOf = (w: RuleWorld, state: StateId) => Number(w.states.prop(state, "power"))

const withConnections = (w: RuleWorld, state: StateId, c: Connection) =>
  HORIZONTAL.reduce((s, dir) => w.states.with(s, dir, c), state)

const isFullyConnected = (w: RuleWorld, state: StateId) =>
  HORIZONTAL.every((dir) => isConnected(connection(w, state, dir)))
const isNotConnected = (w: RuleWorld, state: StateId) =>
  HORIZONTAL.every((dir) => !isConnected(connection(w, state, dir)))

/** `connectsTo(state, dir)`; `dir` points from the wire toward `state`, `null` for the diagonal checks. */
function connectsTo(w: RuleWorld, state: StateId, dir: Dir | null): boolean {
  const id = typeId(w, state)
  if (id === REDSTONE_WIRE) return true
  if (id === REPEATER) {
    const facing = w.states.prop(state, "facing") as Dir
    return facing === dir || OPPOSITE[facing] === dir
  }
  if (id === OBSERVER) return w.states.prop(state, "facing") === dir
  return dir !== null && (w.states.typeOf(state).behavior.emitsPower?.(w, state) ?? false)
}

/** `canRunOnTop`; hoppers are outside the supported block set. */
const canRunOnTop = (w: RuleWorld, pos: Pos) => w.isSideSolidFullSquare(pos, "up")

function renderConnection(w: RuleWorld, pos: Pos, dir: Dir, openAbove: boolean): Connection {
  const side = offset(pos, dir)
  const sideState = w.getState(side)
  if (openAbove && canRunOnTop(w, side) && connectsTo(w, w.getState(offset(side, "up")), null)) {
    return w.isSideSolidFullSquare(side, OPPOSITE[dir]) ? "up" : "side"
  }
  return !connectsTo(w, sideState, dir) &&
    (isSolid(w, sideState) || !connectsTo(w, w.getState(offset(side, "down")), null))
    ? "none"
    : "side"
}

const openAbove = (w: RuleWorld, pos: Pos) => !isSolid(w, w.getState(offset(pos, "up")))

/** `getDefaultWireState`: fills only the sides `state` does not already connect. */
function defaultWireState(w: RuleWorld, state: StateId, pos: Pos): StateId {
  const open = openAbove(w, pos)
  let s = state
  for (const dir of HORIZONTAL) {
    if (!isConnected(connection(w, s, dir))) {
      s = w.states.with(s, dir, renderConnection(w, pos, dir, open))
    }
  }
  return s
}

/** `getPlacementState(world, state, pos)`: recomputes connections, then pads a lone axis. */
function placementState(w: RuleWorld, state: StateId, pos: Pos): StateId {
  const wasDot = isNotConnected(w, state)
  let s = defaultWireState(w, withConnections(w, state, "none"), pos)
  if (wasDot && isNotConnected(w, s)) return s
  const north = isConnected(connection(w, s, "north"))
  const south = isConnected(connection(w, s, "south"))
  const east = isConnected(connection(w, s, "east"))
  const west = isConnected(connection(w, s, "west"))
  const noNorthSouth = !north && !south
  const noEastWest = !east && !west
  if (!west && noNorthSouth) s = w.states.with(s, "west", "side")
  if (!east && noNorthSouth) s = w.states.with(s, "east", "side")
  if (!north && noEastWest) s = w.states.with(s, "north", "side")
  if (!south && noEastWest) s = w.states.with(s, "south", "side")
  return s
}

/** `getReceivedRedstonePower`: outside power with wires muted, else the best adjacent wire minus one. */
function receivedWirePower(w: RuleWorld, pos: Pos): number {
  wiresGivePower = false
  let outside: number
  try {
    outside = receivedPower(w, pos)
  } finally {
    wiresGivePower = true
  }
  let wire = 0
  if (outside < 15) {
    const above = w.getState(offset(pos, "up"))
    for (const dir of HORIZONTAL) {
      const side = offset(pos, dir)
      const sideState = w.getState(side)
      wire = Math.max(wire, wirePower(w, sideState))
      if (isSolid(w, sideState) && !isSolid(w, above)) {
        wire = Math.max(wire, wirePower(w, w.getState(offset(side, "up"))))
      } else if (!isSolid(w, sideState)) {
        wire = Math.max(wire, wirePower(w, w.getState(offset(side, "down"))))
      }
    }
  }
  return Math.max(outside, wire - 1)
}

const wirePower = (w: RuleWorld, state: StateId) => (isWire(w, state) ? powerOf(w, state) : 0)

/** `BlockPos#hashCode` → `HashMap` bucket index for the default 16-bucket table. */
function bucket(p: Pos): number {
  const h = (Math.imul((p[1] + Math.imul(p[2], 31)) | 0, 31) + p[0]) | 0
  return (h ^ (h >>> 16)) & 15
}

/**
 * The seven update centers of `update`, in `HashSet<BlockPos>` iteration order: by bucket, then
 * insertion order within a bucket (seven entries never resize or treeify the table).
 */
export function hashedCenters(pos: Pos): Pos[] {
  return [pos, ...VALUES_ORDER.map((dir) => offset(pos, dir))].toSorted(
    (a, b) => bucket(a) - bucket(b),
  )
}

/** `update`: the seven-center NC still runs when the re-read state differs and the write is skipped. */
function update(w: RuleWorld, pos: Pos, state: StateId) {
  const power = receivedWirePower(w, pos)
  if (powerOf(w, state) === power) return
  if (w.getState(pos) === state) {
    w.setBlockState(pos, w.states.with(state, "power", String(power)), NOTIFY_LISTENERS)
  }
  const type = w.states.typeOf(state)
  for (const center of hashedCenters(pos)) w.updateNeighborsAlways(center, type)
}

/** `updateNeighbors`: only for an actual wire at `pos`, the center itself then its six neighbors. */
function notifyWire(w: RuleWorld, pos: Pos, type: BlockType) {
  if (!isWire(w, w.getState(pos))) return
  w.updateNeighborsAlways(pos, type)
  for (const dir of VALUES_ORDER) w.updateNeighborsAlways(offset(pos, dir), type)
}

function updateOffsetNeighbors(w: RuleWorld, pos: Pos, type: BlockType) {
  for (const dir of HORIZONTAL) notifyWire(w, offset(pos, dir), type)
  for (const dir of HORIZONTAL) {
    const side = offset(pos, dir)
    notifyWire(w, offset(side, isSolid(w, w.getState(side)) ? "up" : "down"), type)
  }
}

const canStay = (w: RuleWorld, pos: Pos) => canRunOnTop(w, offset(pos, "down"))

function weak(w: RuleWorld, pos: Pos, state: StateId, dir: Dir): number {
  if (!wiresGivePower || dir === "down") return 0
  const power = powerOf(w, state)
  if (power === 0 || dir === "up") return power
  return isConnected(connection(w, placementState(w, state, pos), OPPOSITE[dir])) ? power : 0
}

const wireBehavior: BlockBehavior = {
  // Stored connections may lag behind neighbors in a settled world, so only support and power are checked.
  checkCold(w, pos, state) {
    if (!canStay(w, pos)) return "redstone wire has no support"
    return powerOf(w, state) === receivedWirePower(w, pos)
      ? null
      : "redstone wire power does not match its inputs"
  },
  emitsPower: () => wiresGivePower,
  weakPower: weak,
  strongPower: weak,
  getStateForNeighborUpdate(w, pos, state, direction) {
    if (direction === "down") return state
    if (direction === "up") return placementState(w, state, pos)
    const c = renderConnection(w, pos, direction, openAbove(w, pos))
    if (
      isConnected(c) === isConnected(connection(w, state, direction)) &&
      !isFullyConnected(w, state)
    ) {
      return w.states.with(state, direction, c)
    }
    const dot = withConnections(w, state, "side")
    return placementState(w, w.states.with(dot, direction, c), pos)
  },
  // A connected side without a wire beside it sends one PP to each diagonal wire, below first.
  prepare(w, pos, state, flags, maxUpdateDepth) {
    for (const dir of HORIZONTAL) {
      if (!isConnected(connection(w, state, dir))) continue
      const side = offset(pos, dir)
      if (isWire(w, w.getState(side))) continue
      for (const vertical of ["down", "up"] as const) {
        const diagonal = offset(side, vertical)
        if (!isWire(w, w.getState(diagonal))) continue
        const neighbor = offset(pos, vertical)
        w.replaceWithStateForNeighborUpdate(
          OPPOSITE[dir],
          w.getState(neighbor),
          diagonal,
          neighbor,
          flags,
          maxUpdateDepth,
        )
      }
    }
  },
  neighborUpdate(w, pos, state) {
    if (canStay(w, pos)) update(w, pos, state)
    else w.removeBlock(pos, false)
  },
  onBlockAdded(w, pos, state, oldState) {
    const type = w.states.typeOf(state)
    if (w.states.typeOf(oldState) === type) return
    update(w, pos, state)
    w.updateNeighborsAlways(offset(pos, "up"), type)
    w.updateNeighborsAlways(offset(pos, "down"), type)
    updateOffsetNeighbors(w, pos, type)
  },
  onStateReplaced(w, pos, state, newState, moved) {
    const type = w.states.typeOf(state)
    if (moved || w.states.typeOf(newState) === type) return
    for (const dir of VALUES_ORDER) w.updateNeighborsAlways(offset(pos, dir), type)
    update(w, pos, state)
    updateOffsetNeighbors(w, pos, type)
  },
}

const CONNECTION: readonly Connection[] = ["none", "side", "up"]

export const redstoneWire: BlockTypeDef = {
  id: REDSTONE_WIRE,
  properties: {
    north: CONNECTION,
    east: CONNECTION,
    south: CONNECTION,
    west: CONNECTION,
    power: Array.from({ length: 16 }, (_, i) => String(i)),
  },
  material: THIN,
  behavior: wireBehavior,
}

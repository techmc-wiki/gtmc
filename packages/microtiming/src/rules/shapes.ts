import { dropStacks } from "../entity/drop"
import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { blockTags, materialBlocks, MaterialField, MaterialFlag } from "./materials"
import { HORIZONTAL, VALUES_ORDER } from "./redstone"
import type { BlockBehavior, BlockTypeDef, RuleWorld, StateDef, StateId } from "./registry"
import { scheduleWaterloggedTick } from "./water"

type Horizontal = Exclude<Dir, "up" | "down">

const CCW: Record<Horizontal, Horizontal> = {
  north: "west",
  east: "north",
  south: "east",
  west: "south",
}
const X_AXIS: Record<string, boolean> = { east: true, west: true }
const WALL_PROBE: Record<Horizontal, number> = { north: 2, east: 4, south: 8, west: 16 }
const WALL_POST = 1
const ALL_WALL_PROBES = 31
const SHAPE_CLASS = {
  stairs: "net.minecraft.block.StairsBlock",
  fence: "net.minecraft.block.FenceBlock",
  gate: "net.minecraft.block.FenceGateBlock",
  pane: "net.minecraft.block.PaneBlock",
  wall: "net.minecraft.block.WallBlock",
  leaves: "net.minecraft.block.LeavesBlock",
} as const
const PREVENT_CONNECTION: Record<string, true> = {
  "minecraft:barrier": true,
  "minecraft:carved_pumpkin": true,
  "minecraft:jack_o_lantern": true,
  "minecraft:melon": true,
  "minecraft:pumpkin": true,
}

export function canWallConnect(facing: string, side: Dir): boolean {
  return side !== "up" && side !== "down" && Boolean(X_AXIS[facing]) !== Boolean(X_AXIS[side])
}

function isBlockClass(
  state: StateDef,
  type: (typeof SHAPE_CLASS)[keyof typeof SHAPE_CLASS],
): boolean {
  return state.type.materials.overrides.getStateForNeighborUpdate === type
}

/** Stairs read both neighbors from the live world, not from the PP's supplied state. */
function stairShape(w: RuleWorld, pos: Pos, state: StateId): string {
  const { facing, half } = w.states.get(state).props
  const dir = facing as Horizontal
  for (const front of [true, false]) {
    const neighbor = w.states.get(w.getState(offset(pos, front ? dir : OPPOSITE[dir])))
    if (!isBlockClass(neighbor, SHAPE_CLASS.stairs) || neighbor.props.half !== half) continue
    const other = neighbor.props.facing as Horizontal
    if (other === dir || other === OPPOSITE[dir]) continue
    const side = w.states.get(w.getState(offset(pos, front ? OPPOSITE[other] : other)))
    if (
      isBlockClass(side, SHAPE_CLASS.stairs) &&
      side.props.facing === facing &&
      side.props.half === half
    ) {
      continue
    }
    return `${front ? "outer" : "inner"}_${other === CCW[dir] ? "left" : "right"}`
  }
  return "straight"
}

const stairs: BlockBehavior = {
  checkCold(w, pos, state) {
    return w.states.prop(state, "shape") === stairShape(w, pos, state)
      ? null
      : "stair shape does not match its neighbors"
  },
  getStateForNeighborUpdate(w, pos, state, dir) {
    scheduleWaterloggedTick(w, pos, state)
    return dir === "up" || dir === "down"
      ? state
      : w.states.with(state, "shape", stairShape(w, pos, state))
  },
}

function connects(
  w: RuleWorld,
  kind: "fence" | "pane" | "wall",
  id: string,
  neighborId: StateId,
  neighborPos: Pos,
  face: Dir,
): boolean {
  const neighbor = w.states.get(neighborId)
  const other = neighbor.type.id
  if (kind === "fence") {
    if (
      blockTags.fences.has(other) &&
      blockTags.woodenFences.has(other) === blockTags.woodenFences.has(id)
    ) {
      return true
    }
  } else if (blockTags.walls.has(other) || isBlockClass(neighbor, SHAPE_CLASS.pane)) {
    return true
  }
  if (
    kind !== "pane" &&
    isBlockClass(neighbor, SHAPE_CLASS.gate) &&
    canWallConnect(neighbor.props.facing!, face)
  ) {
    return true
  }
  return (
    !isBlockClass(neighbor, SHAPE_CLASS.leaves) &&
    !Object.hasOwn(PREVENT_CONNECTION, other) &&
    !blockTags.shulkerBoxes.has(other) &&
    w.isSideSolidFullSquare(neighborPos, face, neighborId)
  )
}

function connectedSides(kind: "fence" | "pane"): BlockBehavior {
  return {
    checkCold(w, pos, state) {
      const { type, props } = w.states.get(state)
      for (const dir of HORIZONTAL) {
        const p = offset(pos, dir)
        if (props[dir] !== String(connects(w, kind, type.id, w.getState(p), p, OPPOSITE[dir]))) {
          return `${kind} connections do not match its neighbors`
        }
      }
      return null
    },
    getStateForNeighborUpdate(w, pos, state, dir, neighbor, neighborPos) {
      scheduleWaterloggedTick(w, pos, state)
      if (dir === "up" || dir === "down") return state
      return w.states.with(
        state,
        dir,
        String(connects(w, kind, w.states.typeOf(state).id, neighbor, neighborPos, OPPOSITE[dir])),
      )
    },
  }
}

function wallCoverage(w: RuleWorld, above: StateDef, pos: Pos): number {
  const motion = above.type.id === "minecraft:moving_piston" ? w.getPiston(pos) : null
  if (!motion) return above.material[MaterialField.wallCoverage]
  const { pushed, facing, extending, source, progress } = motion
  // Use the existing head support approximation, retaining the stationary base's probes.
  if (source) {
    if (w.isSideSolidFullSquare(pos, "down", above.id)) return ALL_WALL_PROBES
    const base = extending
      ? 0
      : w.states.get(w.states.with(pushed, "extended", "true")).material[MaterialField.wallCoverage]
    return base | (w.sideCoversSmallSquare(pos, "down") ? WALL_POST : 0)
  }
  const payload = w.states.get(pushed).material
  if (progress === 2) return payload[MaterialField.wallCoverage]
  // Preserve the engine's b36 approximation: only a full cube contributes at half travel.
  return progress === 1 &&
    facing === (extending ? "up" : "down") &&
    payload[MaterialField.collisionFullFaces] === 0b111111
    ? ALL_WALL_PROBES
    : 0
}

function wallState(
  w: RuleWorld,
  pos: Pos,
  state: StateId,
  change?: { dir: Dir; state: StateId; pos: Pos },
): StateId {
  const abovePos = offset(pos, "up")
  const above = w.states.get(change?.dir === "up" ? change.state : w.getState(abovePos))
  const coverage = wallCoverage(w, above, abovePos)
  const { type, props } = w.states.get(state)
  let next: Record<string, string> | undefined
  for (const side of HORIZONTAL as readonly Horizontal[]) {
    let connected = props[side] !== "none"
    if (!change || change.dir === side) {
      const p = change?.pos ?? offset(pos, side)
      connected = connects(w, "wall", type.id, change?.state ?? w.getState(p), p, OPPOSITE[side])
    }
    const shape = connected ? (coverage & WALL_PROBE[side] ? "tall" : "low") : "none"
    if (shape !== props[side]) (next ??= { ...props })[side] = shape
  }
  const arms = next ?? props
  const north = arms.north === "none"
  const east = arms.east === "none"
  const south = arms.south === "none"
  const west = arms.west === "none"
  const tallOpposites =
    (arms.north === "tall" && arms.south === "tall") ||
    (arms.east === "tall" && arms.west === "tall")
  const up = String(
    (isBlockClass(above, SHAPE_CLASS.wall) && above.props.up === "true") ||
      (north && east && south && west) ||
      north !== south ||
      east !== west ||
      (!tallOpposites &&
        (blockTags.wallPostOverride.has(above.type.id) || (coverage & WALL_POST) !== 0)),
  )
  if (up !== props.up) (next ??= { ...props }).up = up
  return next ? w.states.intern(type, next) : state
}

const wall: BlockBehavior = {
  checkCold: (w, pos, state) =>
    wallState(w, pos, state) === state ? null : "wall shape does not match its neighbors",
  getStateForNeighborUpdate(w, pos, state, dir, neighbor, neighborPos) {
    scheduleWaterloggedTick(w, pos, state)
    return dir === "down"
      ? state
      : wallState(w, pos, state, { dir, state: neighbor, pos: neighborPos })
  },
}

function leafDistance(w: RuleWorld, pos: Pos): string {
  let distance = 7
  for (const dir of VALUES_ORDER) {
    const neighbor = w.states.get(w.getState(offset(pos, dir)))
    if (blockTags.logs.has(neighbor.type.id)) return "1"
    if (isBlockClass(neighbor, SHAPE_CLASS.leaves)) {
      distance = Math.min(distance, Number(neighbor.props.distance) + 1)
    }
  }
  return String(distance)
}

const leaves: BlockBehavior = {
  checkCold: (w, pos, state) =>
    w.states.prop(state, "distance") === leafDistance(w, pos)
      ? null
      : "leaf distance does not match its neighbors",
  getStateForNeighborUpdate(w, pos, state, _dir, neighbor) {
    scheduleWaterloggedTick(w, pos, state)
    const type = w.states.typeOf(state)
    if (
      !blockTags.logs.has(w.states.typeOf(neighbor).id) ||
      w.states.prop(state, "distance") !== "1"
    ) {
      w.scheduleBlockTick(pos, type, 1)
    }
    return state
  },
  scheduledTick(w, pos, state) {
    w.setBlockState(pos, w.states.with(state, "distance", leafDistance(w, pos)), NOTIFY_ALL)
  },
  randomTickChance(w, _pos, state) {
    if (w.carpet.leavesNoDecay) return 0
    const { distance, persistent } = w.states.get(state).props
    return distance === "7" && persistent === "false" ? 1 : 0
  },
  randomTick(w, pos, state) {
    dropStacks(w, pos, state)
    w.removeBlock(pos, false)
  },
}

const SHAPE_RULES: Record<string, BlockBehavior> = {
  [SHAPE_CLASS.stairs]: stairs,
  [SHAPE_CLASS.fence]: connectedSides("fence"),
  [SHAPE_CLASS.pane]: connectedSides("pane"),
  [SHAPE_CLASS.wall]: wall,
  [SHAPE_CLASS.leaves]: leaves,
}

export const shapeBlocks: BlockTypeDef[] = []
for (const [id, block] of Object.entries(materialBlocks)) {
  const behavior = SHAPE_RULES[block.overrides.getStateForNeighborUpdate!]
  if (behavior === stairs && block.palette.some(([flags]) => flags & MaterialFlag.randomTicks)) {
    continue
  }
  if (behavior) shapeBlocks.push({ id, behavior })
}

import type { Dir, DoorHalf, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_LISTENERS } from "../world/world"
import { isReceivingPower } from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type RuleWorld,
  type StateId,
} from "./registry"

/** `Block.NOTIFY_LISTENERS | Block.REDRAW_ON_MAIN_THREAD`, used by hand-opened doors and gates. */
const HAND_FLAGS = 10
const HORIZONTAL_FACING = ["north", "south", "west", "east"]
const BOOL = ["true", "false"]

const WOODS = [
  "oak",
  "spruce",
  "birch",
  "jungle",
  "acacia",
  "dark_oak",
  "mangrove",
  "cherry",
  "bamboo",
  "crimson",
  "warped",
]

const is = (w: RuleWorld, state: StateId, prop: string) => w.states.prop(state, prop) === "true"
const DOOR_PAIR_PROPS = ["facing", "open", "hinge", "powered"]

/** The two cells of the door whose half sits at `pos`. */
export function doorHalves(w: RuleWorld, pos: Pos): Record<DoorHalf, Pos> {
  return w.states.prop(w.getState(pos), "half") === "lower"
    ? { lower: pos, upper: offset(pos, "up") }
    : { lower: offset(pos, "down"), upper: pos }
}

/** `DoorBlock#canPlaceAt`: the lower half needs a full top face below; the upper half its lower half. */
function doorCanStay(w: RuleWorld, pos: Pos, state: StateId): boolean {
  const below = offset(pos, "down")
  return w.states.prop(state, "half") === "lower"
    ? w.isSideSolidFullSquare(below, "up")
    : w.states.typeOf(w.getState(below)) === w.states.typeOf(state)
}

/** Both halves present, matching and supported; the engine never repairs a broken door. */
function doorProblem(w: RuleWorld, pos: Pos, state: StateId): string | null {
  const halves = doorHalves(w, pos)
  const other = halves.lower === pos ? halves.upper : halves.lower
  const otherState = w.getState(other)
  const paired =
    w.states.typeOf(otherState) === w.states.typeOf(state) &&
    w.states.prop(otherState, "half") !== w.states.prop(state, "half") &&
    DOOR_PAIR_PROPS.every((p) => w.states.prop(otherState, p) === w.states.prop(state, p))
  if (!paired) return "invalid_door_pair"
  return doorCanStay(w, halves.lower, w.getState(halves.lower)) ? null : "invalid_support"
}

function doorBehavior(openByHand: boolean): BlockBehavior {
  return {
    checkAction: (w, pos, state) =>
      openByHand ? doorProblem(w, pos, state) : "cannot_open_by_hand",
    checkCold: (w, pos, state) => doorProblem(w, pos, state),
    onUse(w, pos, state) {
      if (!openByHand) return "PASS"
      w.setBlockState(pos, w.states.with(state, "open", String(!is(w, state, "open"))), HAND_FLAGS)
      return "CONSUME"
    },
    neighborUpdate(w, pos, state, sourceType) {
      const otherHalf: Dir = w.states.prop(state, "half") === "lower" ? "up" : "down"
      const powered = isReceivingPower(w, pos) || isReceivingPower(w, offset(pos, otherHalf))
      if (sourceType === w.states.typeOf(state) || powered === is(w, state, "powered")) return
      const next = w.states.with(
        w.states.with(state, "powered", String(powered)),
        "open",
        String(powered),
      )
      w.setBlockState(pos, next, NOTIFY_LISTENERS)
    },
    // The vertical PP keeps the two halves in sync; a lower half loses its support from below.
    getStateForNeighborUpdate(w, pos, state, direction, neighborState) {
      const lower = w.states.prop(state, "half") === "lower"
      const vertical = direction === "up" || direction === "down"
      if (!vertical || lower !== (direction === "up")) {
        return lower && direction === "down" && !doorCanStay(w, pos, state) ? AIR : state
      }
      if (
        w.states.typeOf(neighborState) !== w.states.typeOf(state) ||
        w.states.prop(neighborState, "half") === w.states.prop(state, "half")
      ) {
        return AIR
      }
      return DOOR_PAIR_PROPS.reduce(
        (s, p) => w.states.with(s, p, w.states.prop(neighborState, p)),
        state,
      )
    },
  }
}

const DOOR_PROPERTIES = {
  facing: HORIZONTAL_FACING,
  half: ["upper", "lower"],
  hinge: ["left", "right"],
  open: BOOL,
  powered: BOOL,
}
const doorMaterial = (instrument: string) => ({
  isAir: false,
  fullSquare: false,
  solidBlock: false,
  instrument,
  pistonBehavior: "destroy" as const,
})

export const doors: BlockTypeDef[] = [
  ...WOODS.map((wood): BlockTypeDef => ({
    id: `minecraft:${wood}_door`,
    properties: DOOR_PROPERTIES,
    material: doorMaterial("bass"),
    behavior: doorBehavior(true),
    action: "door",
  })),
  {
    id: "minecraft:iron_door",
    properties: DOOR_PROPERTIES,
    material: doorMaterial("harp"),
    behavior: doorBehavior(false),
    action: "door",
  },
]

/**
 * `FenceGateBlock`. The player is always taken to face north, so only a closed gate facing south
 * turns around when opened; nothing else reads that direction.
 */
const fenceGateBehavior: BlockBehavior = {
  checkAction: () => null,
  sideShape: (w, _pos, state, face) => (face === "up" && !is(w, state, "open") ? "center" : "none"),
  collisionSideShape(w, _pos, state, face) {
    if (is(w, state, "open")) return "none"
    const facing = w.states.prop(state, "facing") as Dir
    return face !== facing && face !== OPPOSITE[facing] ? "center" : "none"
  },
  onUse(w, pos, state) {
    let next: StateId
    if (is(w, state, "open")) next = w.states.with(state, "open", "false")
    else {
      next =
        w.states.prop(state, "facing") === "south" ? w.states.with(state, "facing", "north") : state
      next = w.states.with(next, "open", "true")
    }
    w.setBlockState(pos, next, HAND_FLAGS)
    return "CONSUME"
  },
  neighborUpdate(w, pos, state) {
    const powered = isReceivingPower(w, pos)
    if (is(w, state, "powered") === powered) return
    const next = w.states.with(
      w.states.with(state, "powered", String(powered)),
      "open",
      String(powered),
    )
    w.setBlockState(pos, next, NOTIFY_LISTENERS)
  },
  // Walls are not supported blocks, so a perpendicular update always clears `in_wall`.
  getStateForNeighborUpdate(w, _pos, state, direction) {
    const facing = w.states.prop(state, "facing")
    const sideAxisIsX = facing === "north" || facing === "south"
    const directionIsX = direction === "east" || direction === "west"
    const directionIsZ = direction === "north" || direction === "south"
    return (sideAxisIsX ? directionIsX : directionIsZ)
      ? w.states.with(state, "in_wall", "false")
      : state
  },
}

export const fenceGates: BlockTypeDef[] = WOODS.map((wood) => ({
  id: `minecraft:${wood}_fence_gate`,
  properties: { facing: HORIZONTAL_FACING, open: BOOL, powered: BOOL, in_wall: BOOL },
  material: { isAir: false, fullSquare: false, solidBlock: false, instrument: "bass" },
  behavior: fenceGateBehavior,
  action: "fence_gate",
}))

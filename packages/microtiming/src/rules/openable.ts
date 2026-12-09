import { SimError } from "../errors"
import type { Dir, DoorHalf, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_LISTENERS } from "../world/world"
import { blockTags } from "./materials"
import { isReceivingPower } from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type RuleWorld,
  type StateId,
} from "./registry"
import { canWallConnect } from "./shapes"

/** `Block.NOTIFY_LISTENERS | Block.REDRAW_ON_MAIN_THREAD`, used by hand-opened doors and gates. */
const HAND_FLAGS = 10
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

export const doors: BlockTypeDef[] = [
  ...WOODS.map((wood): BlockTypeDef => ({
    id: `minecraft:${wood}_door`,
    behavior: doorBehavior(true),
    action: "door",
  })),
  {
    id: "minecraft:iron_door",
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
  checkCold(w, pos, state) {
    const facing = w.states.prop(state, "facing")
    const side = facing === "east" || facing === "west" ? "north" : "east"
    const inWall =
      blockTags.walls.has(w.states.typeOf(w.getState(offset(pos, side))).id) ||
      blockTags.walls.has(w.states.typeOf(w.getState(offset(pos, OPPOSITE[side]))).id)
    return w.states.prop(state, "in_wall") === String(inWall)
      ? null
      : "fence gate wall state does not match its neighbors"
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
  getStateForNeighborUpdate(w, pos, state, direction, neighborState) {
    if (!canWallConnect(w.states.prop(state, "facing"), direction)) return state
    const inWall =
      blockTags.walls.has(w.states.typeOf(neighborState).id) ||
      blockTags.walls.has(w.states.typeOf(w.getState(offset(pos, OPPOSITE[direction]))).id)
    return w.states.with(state, "in_wall", String(inWall))
  },
}

export const fenceGates: BlockTypeDef[] = WOODS.map((wood) => ({
  id: `minecraft:${wood}_fence_gate`,
  behavior: fenceGateBehavior,
  action: "fence_gate",
}))

/**
 * `TrapdoorBlock`. Opening or closing a waterlogged trapdoor changes the faces water can flow
 * through, and this engine does not run fluid ticks.
 */
function writeTrapdoor(w: RuleWorld, pos: Pos, state: StateId, next: StateId) {
  if (is(w, state, "waterlogged") && is(w, state, "open") !== is(w, next, "open")) {
    throw new SimError("E_UNSUPPORTED_MECHANISM", "waterlogged trapdoor opens or closes", { pos })
  }
  w.setBlockState(pos, next, NOTIFY_LISTENERS)
}

function trapdoorBehavior(openByHand: boolean): BlockBehavior {
  return {
    checkAction: () => (openByHand ? null : "cannot_open_by_hand"),
    onUse(w, pos, state) {
      if (!openByHand) return "PASS"
      writeTrapdoor(w, pos, state, w.states.with(state, "open", String(!is(w, state, "open"))))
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
      writeTrapdoor(w, pos, state, next)
    },
  }
}

export const trapdoors: BlockTypeDef[] = [
  ...WOODS.map((wood): BlockTypeDef => ({
    id: `minecraft:${wood}_trapdoor`,
    behavior: trapdoorBehavior(true),
    action: "trapdoor",
  })),
  {
    id: "minecraft:iron_trapdoor",
    behavior: trapdoorBehavior(false),
    action: "trapdoor",
  },
]

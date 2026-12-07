import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import {
  AIR,
  type BlockBehavior,
  type BlockType,
  type BlockTypeDef,
  type RuleWorld,
  type StateId,
} from "./registry"

const FACE = ["floor", "wall", "ceiling"] as const
const FACING = ["north", "south", "west", "east"] as const

/** `WallMountedBlock#getDirection`: the direction the block points away from its support. */
export function attachedDirection(w: RuleWorld, state: StateId): Dir {
  const face = w.states.prop(state, "face")
  if (face === "ceiling") return "down"
  if (face === "floor") return "up"
  return w.states.prop(state, "facing") as Dir
}

/** `WallMountedBlock#canPlaceAt`: the support's facing side must be a full square. */
export function canStay(w: RuleWorld, pos: Pos, state: StateId): boolean {
  const dir = attachedDirection(w, state)
  return w.isSideSolidFullSquare(offset(pos, OPPOSITE[dir]), dir)
}

export const wallMountedProperties = { face: FACE, facing: FACING }

/** `WallMountedBlock#getStateForNeighborUpdate`: drops to air when its support goes away. */
export function wallMountedNeighborUpdate(
  w: RuleWorld,
  pos: Pos,
  state: StateId,
  direction: Dir,
): StateId {
  return OPPOSITE[attachedDirection(w, state)] === direction && !canStay(w, pos, state)
    ? AIR
    : state
}

const typeOf = (w: RuleWorld, state: StateId): BlockType => w.states.typeOf(state)
const powered = (w: RuleWorld, state: StateId) => w.states.prop(state, "powered") === "true"
// `ButtonBlock#updateNeighbors`: the button itself, then its support.
const notify = (w: RuleWorld, pos: Pos, state: StateId) => {
  w.updateNeighborsAlways(pos, typeOf(w, state))
  w.updateNeighborsAlways(offset(pos, OPPOSITE[attachedDirection(w, state)]), typeOf(w, state))
}

function buttonBehavior(pressTicks: number): BlockBehavior {
  return {
    checkAction: (w, pos, state) =>
      powered(w, state) ? "already_powered" : canStay(w, pos, state) ? null : "invalid_support",
    checkCold: (w, pos, state) =>
      powered(w, state)
        ? "pressed button has no recorded release"
        : canStay(w, pos, state)
          ? null
          : "button has no valid support",
    onUse(w, pos, state) {
      if (powered(w, state)) return "CONSUME"
      w.setBlockState(pos, w.states.with(state, "powered", "true"), NOTIFY_ALL)
      notify(w, pos, state)
      w.scheduleBlockTick(pos, typeOf(w, state), pressTicks)
      return "CONSUME"
    },
    // No projectiles are simulated, so a pressed button always releases.
    scheduledTick(w, pos, state) {
      if (!powered(w, state)) return
      w.setBlockState(pos, w.states.with(state, "powered", "false"), NOTIFY_ALL)
      notify(w, pos, state)
    },
    onStateReplaced(w, pos, state, newState, moved) {
      if (!moved && w.states.typeOf(newState) !== typeOf(w, state) && powered(w, state)) {
        notify(w, pos, state)
      }
    },
    getStateForNeighborUpdate: (w, pos, state, direction) =>
      wallMountedNeighborUpdate(w, pos, state, direction),
  }
}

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

const NON_SOLID = { isAir: false, fullSquare: false, solidBlock: false }

/** `Blocks#createStoneButtonBlock` (20 gt) and `#createWoodenButtonBlock` (30 gt). */
export const buttons: BlockTypeDef[] = [
  ...["stone", "polished_blackstone"].map((m) => [m, 20] as const),
  ...WOODS.map((m) => [m, 30] as const),
].map(([material, ticks]) => ({
  id: `minecraft:${material}_button`,
  properties: { ...wallMountedProperties, powered: ["true", "false"] },
  material: NON_SOLID,
  behavior: buttonBehavior(ticks),
  action: "button",
}))

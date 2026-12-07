import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type Material,
  type RuleWorld,
  type StateId,
} from "./registry"

const NON_SOLID: Material = {
  isAir: false,
  fullSquare: false,
  solidBlock: false,
  instrument: "harp",
  pistonBehavior: "destroy",
}
const wallMountedProperties = {
  face: ["floor", "wall", "ceiling"],
  facing: ["north", "south", "west", "east"],
  powered: ["true", "false"],
}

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

const powered = (w: RuleWorld, state: StateId) => w.states.prop(state, "powered") === "true"

/** `ButtonBlock/LeverBlock#updateNeighbors`: the block itself, then its support. */
function notify(w: RuleWorld, pos: Pos, state: StateId) {
  const type = w.states.typeOf(state)
  w.updateNeighborsAlways(pos, type)
  w.updateNeighborsAlways(offset(pos, OPPOSITE[attachedDirection(w, state)]), type)
}

/** Shared by buttons and levers: support, power output and removal while powered. */
const mounted: BlockBehavior = {
  emitsPower: () => true,
  weakPower: (w, _pos, state) => (powered(w, state) ? 15 : 0),
  strongPower: (w, _pos, state, dir) =>
    powered(w, state) && attachedDirection(w, state) === dir ? 15 : 0,
  onStateReplaced(w, pos, state, newState, moved) {
    if (!moved && w.states.typeOf(newState) !== w.states.typeOf(state) && powered(w, state)) {
      notify(w, pos, state)
    }
  },
  // `WallMountedBlock#getStateForNeighborUpdate`: drops to air when its support goes away.
  getStateForNeighborUpdate: (w, pos, state, direction) =>
    OPPOSITE[attachedDirection(w, state)] === direction && !canStay(w, pos, state) ? AIR : state,
}

function buttonBehavior(pressTicks: number): BlockBehavior {
  return {
    ...mounted,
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
      w.scheduleBlockTick(pos, w.states.typeOf(state), pressTicks)
      return "CONSUME"
    },
    // No projectiles are simulated, so a pressed button always releases.
    scheduledTick(w, pos, state) {
      if (!powered(w, state)) return
      w.setBlockState(pos, w.states.with(state, "powered", "false"), NOTIFY_ALL)
      notify(w, pos, state)
    },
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

/** `Blocks#createStoneButtonBlock` (20 gt) and `#createWoodenButtonBlock` (30 gt). */
export const buttons: BlockTypeDef[] = [
  ...["stone", "polished_blackstone"].map((m) => [m, 20] as const),
  ...WOODS.map((m) => [m, 30] as const),
].map(([material, ticks]) => ({
  id: `minecraft:${material}_button`,
  properties: wallMountedProperties,
  material: NON_SOLID,
  behavior: buttonBehavior(ticks),
  action: "button",
}))

/** `LeverBlock`: toggles on use; no scheduled tick. */
export const lever: BlockTypeDef = {
  id: "minecraft:lever",
  properties: wallMountedProperties,
  material: NON_SOLID,
  action: "lever",
  behavior: {
    ...mounted,
    checkAction: (w, pos, state) => (canStay(w, pos, state) ? null : "invalid_support"),
    checkCold: (w, pos, state) => (canStay(w, pos, state) ? null : "lever has no valid support"),
    onUse(w, pos, state) {
      const next = w.states.with(state, "powered", powered(w, state) ? "false" : "true")
      w.setBlockState(pos, next, NOTIFY_ALL)
      notify(w, pos, next)
      return "CONSUME"
    },
  },
}

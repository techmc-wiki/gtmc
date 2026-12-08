import type { Dir, Pos } from "../wire"
import { offset } from "../world/geometry"
import { MaterialField, MaterialFlag } from "./materials"
import type { RuleWorld } from "./registry"

/** `Direction.values()`: down, up, north, south, west, east. */
export const VALUES_ORDER: readonly Dir[] = ["down", "up", "north", "south", "west", "east"]
/** `Direction.Type.HORIZONTAL`: north, east, south, west. */
export const HORIZONTAL: readonly Dir[] = ["north", "east", "south", "west"]

export const REDSTONE_BLOCK = "minecraft:redstone_block"
export const REDSTONE_WIRE = "minecraft:redstone_wire"

export function emitsPower(w: RuleWorld, pos: Pos): boolean {
  return Boolean(
    w.states.get(w.getState(pos)).material[MaterialField.flags] & MaterialFlag.emitsPower,
  )
}

/** `RedstoneView#getStrongRedstonePower`. */
export function strongPower(w: RuleWorld, pos: Pos, dir: Dir): number {
  const state = w.getState(pos)
  return w.states.typeOf(state).behavior.strongPower?.(w, pos, state, dir) ?? 0
}

export function weakPower(w: RuleWorld, pos: Pos, dir: Dir): number {
  const state = w.getState(pos)
  return w.states.typeOf(state).behavior.weakPower?.(w, pos, state, dir) ?? 0
}

/** `RedstoneView#getReceivedStrongRedstonePower`: direct strong power only, no relaying. */
export function receivedStrongPower(w: RuleWorld, pos: Pos): number {
  let power = 0
  for (const dir of VALUES_ORDER) {
    power = Math.max(power, strongPower(w, offset(pos, dir), dir))
    if (power >= 15) return power
  }
  return power
}

/** `RedstoneView#getEmittedRedstonePower(pos, direction)`: weak power, or strong power a conductor relays. */
export function emittedPower(w: RuleWorld, pos: Pos, dir: Dir): number {
  const weak = weakPower(w, pos, dir)
  return w.states.get(w.getState(pos)).material[MaterialField.flags] & MaterialFlag.solidBlock
    ? Math.max(weak, receivedStrongPower(w, pos))
    : weak
}

/** `RedstoneView#isReceivingRedstonePower`, which checks in `Direction.values()` order. */
export function isReceivingPower(w: RuleWorld, pos: Pos): boolean {
  return VALUES_ORDER.some((dir) => emittedPower(w, offset(pos, dir), dir) > 0)
}

/** `RedstoneView#getReceivedRedstonePower`. */
export function receivedPower(w: RuleWorld, pos: Pos): number {
  let power = 0
  for (const dir of VALUES_ORDER) {
    const p = emittedPower(w, offset(pos, dir), dir)
    if (p >= 15) return 15
    if (p > power) power = p
  }
  return power
}

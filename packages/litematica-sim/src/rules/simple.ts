import { NOTIFY_LISTENERS } from "../world/world"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef } from "./registry"

/** `RedstoneBlock`: weak 15 everywhere, never strong; not a conductor. */
export const redstoneBlock: BlockTypeDef = {
  id: "minecraft:redstone_block",
  material: { isAir: false, fullSquare: true, solidBlock: false, instrument: "harp" },
  behavior: { emitsPower: () => true, weakPower: () => 15 },
}

/** `RedstoneLampBlock`: lights at once, goes dark 4 gt after losing power. */
export const redstoneLamp: BlockTypeDef = {
  id: "minecraft:redstone_lamp",
  properties: { lit: ["true", "false"] },
  material: { isAir: false, fullSquare: true, solidBlock: true, instrument: "harp" },
  behavior: {
    // A lit lamp without power always has a pending 4 gt tick we cannot recover; an unlit
    // powered lamp is a stable update-detector state.
    checkCold: (w, pos, state) =>
      w.states.prop(state, "lit") === "true" && !isReceivingPower(w, pos)
        ? "lit lamp without power has an unknown pending tick"
        : null,
    neighborUpdate(w, pos, state) {
      const lit = w.states.prop(state, "lit") === "true"
      if (lit === isReceivingPower(w, pos)) return
      if (lit) w.scheduleBlockTick(pos, w.states.typeOf(state), 4)
      else w.setBlockState(pos, w.states.with(state, "lit", "true"), NOTIFY_LISTENERS)
    },
    scheduledTick(w, pos, state) {
      if (w.states.prop(state, "lit") === "true" && !isReceivingPower(w, pos)) {
        w.setBlockState(pos, w.states.with(state, "lit", "false"), NOTIFY_LISTENERS)
      }
    },
  },
}

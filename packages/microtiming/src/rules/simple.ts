import { FORCE_STATE, NOTIFY_ALL, NOTIFY_LISTENERS } from "../world/world"
import { blockTags } from "./materials"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef } from "./registry"
import { scheduleWaterloggedTick } from "./water"

/** `RedstoneBlock`: weak 15 everywhere, never strong; not a conductor. */
export const redstoneBlock: BlockTypeDef = {
  id: "minecraft:redstone_block",
  behavior: { weakPower: () => 15 },
}

/** `RedstoneLampBlock`: lights at once, goes dark 4 gt after losing power. */
export const redstoneLamp: BlockTypeDef = {
  id: "minecraft:redstone_lamp",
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

/** `TargetBlock`: projectile hits are not simulated. */
export const target: BlockTypeDef = {
  id: "minecraft:target",
  behavior: {
    checkCold: (w, _pos, state) =>
      Number(w.states.prop(state, "power")) > 0
        ? "powered target has an unknown pending tick"
        : null,
    weakPower: (w, _pos, state) => Number(w.states.prop(state, "power")),
    scheduledTick(w, pos, state) {
      if (w.states.prop(state, "power") !== "0") {
        w.setBlockState(pos, w.states.with(state, "power", "0"), NOTIFY_ALL)
      }
    },
    onBlockAdded(w, pos, state, oldState) {
      const type = w.states.typeOf(state)
      if (
        w.states.typeOf(oldState) !== type &&
        Number(w.states.prop(state, "power")) > 0 &&
        !w.isQueued(pos, type)
      ) {
        w.setBlockState(pos, w.states.with(state, "power", "0"), NOTIFY_LISTENERS | FORCE_STATE)
      }
    },
  },
}

/** `SnowyBlock#getStateForNeighborUpdate`: only the block above changes the snowy property. */
export const podzol: BlockTypeDef = {
  id: "minecraft:podzol",
  behavior: {
    getStateForNeighborUpdate: (w, _pos, state, direction, neighborState) =>
      direction === "up"
        ? w.states.with(
            state,
            "snowy",
            blockTags.snow.has(w.states.typeOf(neighborState).id) ? "true" : "false",
          )
        : state,
  },
}

/** `EnderChestBlock#getStateForNeighborUpdate`: only a waterlogged fluid tick. */
export const enderChest: BlockTypeDef = {
  id: "minecraft:ender_chest",
  blockEntity: "inert",
  behavior: {
    getStateForNeighborUpdate(w, pos, state) {
      scheduleWaterloggedTick(w, pos, state)
      return state
    },
  },
}

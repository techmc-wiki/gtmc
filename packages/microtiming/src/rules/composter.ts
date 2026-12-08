import { NOTIFY_ALL } from "../world/world"
import type { BlockTypeDef } from "./registry"

export const composters: BlockTypeDef[] = [
  {
    id: "minecraft:composter",
    behavior: {
      comparatorOutput(w, _pos, state) {
        return Number(w.states.prop(state, "level"))
      },
      checkCold(w, _pos, state) {
        return w.states.prop(state, "level") === "7"
          ? "level 7 composter has no recorded maturity tick"
          : null
      },
      onBlockAdded(w, pos, state) {
        if (w.states.prop(state, "level") === "7") {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 20)
        }
      },
      scheduledTick(w, pos, state) {
        if (w.states.prop(state, "level") === "7") {
          w.setBlockState(pos, w.states.with(state, "level", "8"), NOTIFY_ALL)
        }
      },
    },
  },
]

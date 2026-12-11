import { damageEntity, isFireImmune, setOnFireFor } from "../entity/damage"
import { blockTags } from "./materials"
import { AIR, type BlockTypeDef } from "./registry"

export const soulFire: BlockTypeDef = {
  id: "minecraft:soul_fire",
  behavior: {
    getStateForNeighborUpdate(w, [x, y, z], state) {
      const below = w.states.typeOf(w.getState([x, y - 1, z])).id
      return blockTags.soulFireBase.has(below) ? state : AIR
    },
    onEntityCollision(w, _pos, _state, entity) {
      if (entity.kind === "obstacle") return
      if (!isFireImmune(entity) && ++entity.fireTicks === 0) setOnFireFor(entity, 8)
      damageEntity(w, entity, "inFire", 2, () => {
        const [x, y, z] = entity.pos
        return w.sample("drop", [Math.floor(x), Math.floor(y), Math.floor(z)])
      })
    },
  },
}

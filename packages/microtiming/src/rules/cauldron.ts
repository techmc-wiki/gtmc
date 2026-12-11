import { damageEntity, isFireImmune, isOnFire, setOnFireFor } from "../entity/damage"
import { ENTITY_SIZE, type EntityState } from "../entity/types"
import { NOTIFY_ALL } from "../world/world"
import type { BlockTypeDef } from "./registry"

function touchesFluid(
  entity: Exclude<EntityState, { kind: "obstacle" }>,
  y: number,
  height: number,
): boolean {
  const bottom = entity.pos[1]
  return bottom < y + height && bottom + Math.fround(ENTITY_SIZE[entity.kind][1]) > y + 0.25
}

export const cauldrons: BlockTypeDef[] = [
  { id: "minecraft:cauldron", behavior: { comparatorOutput: () => 0 } },
  {
    id: "minecraft:water_cauldron",
    behavior: {
      comparatorOutput: (w, _pos, state) => Number(w.states.prop(state, "level")),
      onEntityCollision(w, pos, state, entity) {
        if (entity.kind === "obstacle" || !isOnFire(entity)) return
        const level = Number(w.states.prop(state, "level"))
        if (!touchesFluid(entity, pos[1], (6 + 3 * level) / 16)) return
        entity.fireTicks = 0
        const next =
          level === 1
            ? w.states.parse("minecraft:cauldron")
            : w.states.with(state, "level", String(level - 1))
        w.setBlockState(pos, next, NOTIFY_ALL)
      },
    },
  },
  {
    id: "minecraft:lava_cauldron",
    behavior: {
      comparatorOutput: () => 3,
      onEntityCollision(w, pos, _state, entity) {
        if (
          entity.kind === "obstacle" ||
          isFireImmune(entity) ||
          !touchesFluid(entity, pos[1], 0.9375)
        ) {
          return
        }
        setOnFireFor(entity, 15)
        damageEntity(w, entity, "lava", 4, () => {
          const [x, y, z] = entity.pos
          return w.sample("drop", [Math.floor(x), Math.floor(y), Math.floor(z)])
        })
      },
    },
  },
]

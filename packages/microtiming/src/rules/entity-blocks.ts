import { ENTITY_SIZE } from "../entity/types"
import type { BlockTypeDef } from "./registry"

const WEB_SLOW = [0.25, Math.fround(0.05), 0.25] as const

// Slime and honey landing override fall damage and audiovisual effects only, neither simulated here.
export const entityBlocks: BlockTypeDef[] = [
  {
    id: "minecraft:cobweb",
    behavior: {
      onEntityCollision(_w, _pos, _state, entity) {
        if (entity.kind === "obstacle") return
        entity.fallDistance = 0
        entity.slow = WEB_SLOW
      },
    },
  },
  {
    id: "minecraft:slime_block",
    behavior: {
      onEntityLand(_w, entity) {
        if (entity.kind !== "obstacle" && entity.vel[1] < 0) {
          const [x, y, z] = entity.vel
          entity.vel = [x, -y * 0.8, z]
        }
      },
      onSteppedOn(_w, _pos, _state, entity) {
        if (entity.kind === "obstacle") return
        const [x, y, z] = entity.vel
        const speed = Math.abs(y)
        if (speed < 0.1) {
          const factor = 0.4 + speed * 0.2
          entity.vel = [x * factor, y, z * factor]
        }
      },
    },
  },
  {
    id: "minecraft:honey_block",
    behavior: {
      onEntityCollision(_w, [x, y, z], _state, entity) {
        if (entity.kind === "obstacle" || entity.onGround || entity.pos[1] > y + 0.9375 - 1e-7) {
          return
        }
        const [vx, vy, vz] = entity.vel
        if (vy >= -0.08) return
        const edge = 0.4375 + Math.fround(Math.fround(ENTITY_SIZE[entity.kind][0]) / 2)
        if (
          Math.abs(x + 0.5 - entity.pos[0]) + 1e-7 <= edge &&
          Math.abs(z + 0.5 - entity.pos[2]) + 1e-7 <= edge
        ) {
          return
        }
        const scale = vy < -0.13 ? -0.05 / vy : 1
        entity.vel = [vx * scale, -0.05, vz * scale]
        entity.fallDistance = 0
      },
    },
  },
]

import { SimError } from "../errors"
import { EMPTY_SHULKER_TAG } from "../rules/loot"
import { blockTags, fireproofItems } from "../rules/materials"
import type { JavaRandom, RuleWorld } from "../rules/registry"
import { dropEntityStack, scatter } from "./drop"
import type { EntityState } from "./types"

export type DamageSource = "inFire" | "onFire" | "lava" | "explosion"

type Moving = Exclude<EntityState, { kind: "obstacle" }>
const f = Math.fround

export function isFireImmune(entity: Moving): boolean {
  return entity.kind === "tnt" || (entity.kind === "item" && fireproofItems.has(entity.stack.id))
}

export function isOnFire(entity: Moving): boolean {
  return entity.fireTicks > 0 && !isFireImmune(entity)
}

export function setOnFireFor(entity: Moving, seconds: number): void {
  entity.fireTicks = Math.max(entity.fireTicks, seconds * 20)
}

export function damageEntity(
  w: RuleWorld,
  entity: EntityState,
  source: DamageSource,
  amount: number,
  random: () => JavaRandom,
): void {
  switch (entity.kind) {
    case "item": {
      if (w.isRemoved(entity)) return
      const { id, tag } = entity.stack
      if (source === "explosion" ? id === "minecraft:nether_star" : isFireImmune(entity)) return
      entity.health = Math.trunc(f(f(entity.health) - amount))
      if (entity.health > 0) return
      if (
        tag !== null &&
        ((blockTags.shulkerBoxes.has(id) && tag !== EMPTY_SHULKER_TAG) || id === "minecraft:bundle")
      ) {
        throw new SimError(
          "E_UNSUPPORTED_MECHANISM",
          `${source === "explosion" ? "explosion" : source === "lava" ? "lava" : "fire"} destroying an item with contents`,
          { item: id, pos: entity.pos },
        )
      }
      w.removeEntity(entity)
      return
    }
    case "minecart":
    case "hopper_minecart": {
      if (w.isRemoved(entity)) return
      entity.wobble = f(entity.wobble + f(10 * amount))
      if (entity.wobble <= 40) return
      // `dropItems`: `kill()` (storage carts scatter first), then the cart item, then `onBroken`.
      const stream = random()
      if (entity.kind === "hopper_minecart") {
        scatter(w, entity.pos, entity.items, stream)
        entity.items.fill(null)
      }
      w.removeEntity(entity)
      dropEntityStack(w, entity, { id: `minecraft:${entity.kind}`, count: 1, tag: null }, stream)
      if (entity.kind === "hopper_minecart") scatter(w, entity.pos, entity.items, stream)
      return
    }
    case "tnt":
    case "falling_block":
    case "obstacle":
      return
    default:
      entity satisfies never
  }
}

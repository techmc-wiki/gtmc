import { SimError } from "../errors"
import type { RuleWorld } from "../rules/registry"
import { tickFallingBlock } from "./falling-block"
import { tickItem } from "./item"
import { tickMinecart } from "./minecart"
import { tickTnt } from "./tnt"
import type { EntityState } from "./types"

export function tickEntity(w: RuleWorld, entity: EntityState): void {
  switch (entity.kind) {
    case "item":
      return tickItem(w, entity)
    case "minecart":
    case "hopper_minecart":
      return tickMinecart(w, entity)
    case "tnt":
      return tickTnt(w, entity)
    case "falling_block":
      return tickFallingBlock(w, entity)
    case "obstacle":
      throw new SimError("E_ENGINE_FAULT", "obstacles do not tick")
    default: {
      const unreachable: never = entity
      return unreachable
    }
  }
}

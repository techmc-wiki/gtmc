import { SimError } from "../errors"
import type { RuleWorld } from "../rules/registry"
import type { EntityState } from "./types"

export function tickEntity(_w: RuleWorld, entity: EntityState): void {
  switch (entity.kind) {
    case "item":
    case "minecart":
    case "hopper_minecart":
      throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported entity tick: ${entity.kind}`)
    case "obstacle":
      throw new SimError("E_ENGINE_FAULT", "obstacles do not tick")
    default: {
      const unreachable: never = entity
      return unreachable
    }
  }
}

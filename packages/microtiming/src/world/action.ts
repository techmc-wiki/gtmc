import { SimError } from "../errors"
import type { ActionDecl } from "../import/sidecar"
import type { Pos } from "../wire"
import type { World } from "./world"

export function checkActionBounds(world: World, actionId: string, at: Pos): void {
  if (world.cellOf(at) < 0) {
    throw new SimError("E_ACTION_OUTSIDE", `action ${actionId} targets outside the domain`, {
      pointer: `/actions/${actionId}`,
      pos: at,
    })
  }
}

export function actionTargetReason(world: World, action: ActionDecl) {
  const state = world.getState(action.at)
  const type = world.states.typeOf(state)
  return type.action !== action.type
    ? "type_mismatch"
    : type.behavior.checkAction?.(world, action.at, state)
}

export function validateActionTarget(
  world: World,
  actionId: string,
  action: ActionDecl,
  node?: string,
  generated = false,
): boolean {
  checkActionBounds(world, actionId, action.at)
  const reason = actionTargetReason(world, action)
  if (!reason) return true
  if (generated) return false
  throw new SimError("E_ACTION_TARGET", `action ${actionId}: ${reason}`, {
    pointer: `/actions/${actionId}`,
    reason,
    ...(node !== undefined && { node }),
    pos: action.at,
    state: world.states.get(world.getState(action.at)).name,
  })
}

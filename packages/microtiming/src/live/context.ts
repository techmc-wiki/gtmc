import { coldWorld, resolveBots } from "../import/cold"
import type { Blueprint } from "../import/litematic"
import type { Sidecar } from "../import/sidecar"
import { createRuleset, StateTable } from "../rules"
import { doorHalves } from "../rules/openable"
import type { DoorHalf, Pos } from "../wire"
import { actionTargetReason, validateActionTarget } from "../world/action"
import type { ActionInput, SimContext } from "../world/world"

export function prepareLive(blueprint: Blueprint, sidecar: Sidecar) {
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const ctx: SimContext = {
    ruleset,
    states,
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
    carpet: sidecar.carpet,
    gamerules: sidecar.gamerules,
    frameWorkLimit: sidecar.frameWorkLimit,
    lightLevel: sidecar.lightLevel,
    trackItemAge: true,
    bots: resolveBots({ ruleset, states }, sidecar.bots),
  }
  const cold = coldWorld(ctx, blueprint, { trace: false })
  const doors = new Map<string, Record<DoorHalf, Pos>>()
  for (const [id, action] of sidecar.actions) {
    // A button saved while pressed is still a valid target: it accepts clicks once it pops out.
    if (actionTargetReason(cold, action) !== "already_powered") {
      validateActionTarget(cold, id, action)
    }
    if (action.type === "door") doors.set(id, doorHalves(cold, action.at))
  }
  return { ctx, cold, doors }
}

export function resolveLiveClick(
  action: ActionInput,
  doors: ReadonlyMap<string, Record<DoorHalf, Pos>>,
  half = action.half ?? "lower",
): ActionInput {
  return action.type === "door" ? { ...action, half, at: doors.get(action.id)![half] } : action
}

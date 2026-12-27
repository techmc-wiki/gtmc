import { SimError } from "../errors"
import { coldWorld, unsupportedBlocks } from "../import/cold"
import { type Blueprint, decodeLitematic } from "../import/litematic"
import { parseGraphSidecar } from "../import/sidecar"
import { createRuleset, StateTable } from "../rules"
import type { ActionType, Pos } from "../wire"
import type { SimContext } from "../world/world"

/** An interactable block `init` declares, with its generated action ID such as `door-1`. */
export interface FoundAction {
  id: string
  type: ActionType
  at: Pos
  /** Full state name, e.g. `minecraft:oak_door[facing=east,...]`. */
  state: string
}

/** An interactable block left out because its action cannot run in the cold state. */
export interface SkippedBlock {
  at: Pos
  state: string
  /** The `checkAction` reason, e.g. `cannot_open_by_hand`. */
  reason: string
}

export interface InitResult {
  /** Sidecar JSON text with a trailing newline, ready to write. */
  sidecar: string
  actions: FoundAction[]
  skipped: SkippedBlock[]
}

export function blueprintBounds(decoded: Blueprint) {
  if (decoded.regions.length === 0) {
    throw new SimError("E_IMPORT_FORMAT", "schematic has no regions")
  }
  const min: Pos = [Infinity, Infinity, Infinity]
  const max: Pos = [-Infinity, -Infinity, -Infinity]
  for (const region of decoded.regions) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], region.min[axis])
      max[axis] = Math.max(max[axis], region.min[axis] + region.size[axis] - 1)
    }
  }
  return { min, max }
}

/**
 * Declares every clickable block of a blueprint. Blocks without rules fail together with
 * `E_UNSUPPORTED_MECHANISM`, listed as `UnsupportedBlock[]` in `details.blocks`.
 */
export function initSidecar(blueprint: Uint8Array): InitResult {
  const decoded = decodeLitematic(blueprint)
  const bounds = blueprintBounds(decoded)
  const { min, max } = bounds
  const sidecar = parseGraphSidecar(
    new TextEncoder().encode(JSON.stringify({ bounds, defaultRoot: "cold", explore: {} })),
  )
  const ruleset = createRuleset()
  const ctx: SimContext = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
    carpet: sidecar.carpet,
    gamerules: sidecar.gamerules,
    frameWorkLimit: sidecar.frameWorkLimit,
    lightLevel: sidecar.lightLevel,
  }
  const blocks = unsupportedBlocks(ctx, decoded)
  if (blocks.length) {
    const names = blocks.map(({ block }) => block).join(", ")
    throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported blocks: ${names}`, { blocks })
  }
  const world = coldWorld(ctx, decoded)
  const actions: FoundAction[] = []
  const skipped: SkippedBlock[] = []
  const counts = new Map<ActionType, number>()
  const actionTable: Record<string, { type: ActionType; at: Pos }> = {}
  const cursor: Pos = [0, 0, 0]
  for (cursor[1] = min[1]; cursor[1] <= max[1]; cursor[1]++) {
    for (cursor[2] = min[2]; cursor[2] <= max[2]; cursor[2]++) {
      for (cursor[0] = min[0]; cursor[0] <= max[0]; cursor[0]++) {
        const stateId = world.getState(cursor)
        const { action: type, behavior } = ctx.states.typeOf(stateId)
        if (type === null) continue
        const { name: state, props } = ctx.states.get(stateId)
        if (type === "door" && props.half === "upper") continue
        const at: Pos = [...cursor]
        const reason = behavior.checkAction?.(world, at, stateId)
        if (reason != null) {
          skipped.push({ at, state, reason })
          continue
        }
        const count = (counts.get(type) ?? 0) + 1
        counts.set(type, count)
        const id = `${type.replaceAll("_", "-")}-${count}`
        actions.push({ id, type, at, state })
        actionTable[id] = { type, at }
      }
    }
  }
  const output = { bounds, defaultRoot: "cold", actions: actionTable, explore: {} }
  return { sidecar: JSON.stringify(output, null, 2) + "\n", actions, skipped }
}

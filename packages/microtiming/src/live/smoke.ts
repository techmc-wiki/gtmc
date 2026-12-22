import { SimError } from "../errors"
import type { LiveSidecar } from "../import/sidecar"
import type { DoorHalf, Pos } from "../wire"
import { type CheckpointRecord, type SimContext, World } from "../world/world"
import { resolveLiveClick } from "./context"
import { TickRandomness } from "./random"
import { advanceLive } from "./session"

/** Smoke budget in ticks, extended as needed to exercise every action once. */
export const SMOKE_TICKS = 1200

export function smokeLive(
  ctx: SimContext,
  cold: CheckpointRecord,
  sidecar: LiveSidecar,
  doors: ReadonlyMap<string, Record<DoorHalf, Pos>>,
): void {
  const randomness = new TickRandomness(sidecar.seed)
  const world = World.restore(ctx, cold, randomness, { trace: false })
  const actions = [...sidecar.actions.keys()]
  // eslint-disable-next-line unicorn/no-array-sort -- Sort this local copy in place.
  actions.sort()
  const ticks = Math.max(SMOKE_TICKS, actions.length)
  let tick = 0
  let i = 0
  try {
    while (tick < ticks && (i < actions.length || !world.isFrozen())) {
      tick++
      let action
      if (i < actions.length && Math.round(((i + 1) * ticks) / (actions.length + 1)) <= tick) {
        const id = actions[i++]!
        action = resolveLiveClick({ id, ...sidecar.actions.get(id)! }, doors)
      }
      advanceLive(world, randomness, tick, action)
    }
  } catch (error) {
    if (error instanceof SimError && !("tick" in error.details)) {
      error.details.tick = tick
    }
    throw error
  }
}

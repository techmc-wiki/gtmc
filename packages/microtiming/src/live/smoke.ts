import { SimError } from "../errors"
import type { LiveSidecar } from "../import/sidecar"
import type { DoorHalf, Pos } from "../wire"
import type { CheckpointRecord, SimContext } from "../world/world"
import { resolveLiveClick } from "./context"
import { LiveSession } from "./session"

/** Runs SMOKE_TICKS from cold, clicking every action once; throws the first SimError. */
export const SMOKE_TICKS = 1200

export function smokeLive(
  ctx: SimContext,
  cold: CheckpointRecord,
  sidecar: LiveSidecar,
  doors: ReadonlyMap<string, Record<DoorHalf, Pos>>,
): void {
  const session = new LiveSession(ctx, cold, sidecar.seed)
  const actions = [...sidecar.actions.keys()]
  // eslint-disable-next-line unicorn/no-array-sort -- Sort this local copy in place.
  actions.sort()
  let i = 0
  try {
    while (session.frontier < SMOKE_TICKS) {
      const tick = session.frontier + 1
      while (
        i < actions.length &&
        Math.round(((i + 1) * SMOKE_TICKS) / (actions.length + 1)) <= tick
      ) {
        const id = actions[i++]!
        session.click(resolveLiveClick({ id, ...sidecar.actions.get(id)! }, doors))
      }
      session.advance()
    }
  } catch (error) {
    if (error instanceof SimError && !("tick" in error.details)) {
      error.details.tick = session.frontier + 1
    }
    throw error
  }
}

import type { Hint } from "./hints"

/** One frame of a busy game tick spawns at most this many chips. */
const MAX_POPS = 24

/** A chip that pops in, holds, then fades out. */
export interface Pop {
  readonly hint: Hint
  readonly born: number
}

export interface Pops {
  readonly items: readonly Pop[]
}

/** What a spawn decision depends on; the viewer passes its whole draw state. */
export interface SpawnInput {
  /** The active run's visible hints, ordered by `start`; null when no run is active. */
  readonly hints: readonly Hint[] | null
  /** First step the current frame shows. */
  readonly from: number
  readonly position: number
}

/**
 * Clears on a new hints array, spawns only the steps a contiguous forward move
 * crosses, and replaces the pops on any other seek.
 */
export function spawn(
  previous: Pops,
  before: SpawnInput & { readonly previous: number },
  input: SpawnInput,
  now: number,
): Pops {
  const { hints, from, position } = input
  if (before.hints !== hints || !hints || position < 0) return { items: [] }
  if (position === before.previous) return previous

  const forward = position > before.previous
  const first = forward && from <= before.previous + 1 ? before.previous + 1 : from
  const spawned = new Map<string, Pop>()
  for (const hint of hints) {
    if (hint.start > position) break
    if (hint.start < first) continue
    // The latest hint of a kind on a block wins, so a busy tick stays readable.
    const key = `${hint.kind}:${hint.pos.join()}`
    spawned.delete(key)
    spawned.set(key, { hint, born: now })
  }
  const fresh = [...spawned.values()].slice(-MAX_POPS)
  return { items: forward ? [...previous.items, ...fresh] : fresh }
}

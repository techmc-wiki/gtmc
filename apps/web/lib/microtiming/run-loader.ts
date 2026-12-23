import type { CoreHalf, GraphSource } from "@gtmc/microtiming/ponder"
import type { Sha } from "@gtmc/microtiming/wire"

import type { RunData } from "@/lib/microtiming/playback"

const MAX_CACHED_RUNS = 8

/** Loads a branch run through `graph`, caching finished runs by LRU and sharing in-flight loads. */
export function createRunLoader(
  graph: GraphSource,
): (branchId: Sha, half: CoreHalf) => Promise<RunData> {
  const runs = new Map<string, RunData>()
  const inflight = new Map<string, Promise<RunData>>()
  return async (branchId: Sha, half: CoreHalf): Promise<RunData> => {
    const key = `${branchId}:${half}`
    const cached = runs.get(key)
    if (cached) {
      runs.delete(key)
      runs.set(key, cached)
      return cached
    }
    const pending = inflight.get(key)
    if (pending) return pending
    const task = graph.run(branchId, half).then((payload): RunData => {
      const run: RunData = { branchId, half, ...payload }
      runs.set(key, run)
      while (runs.size > MAX_CACHED_RUNS) {
        const oldest = runs.keys().next()
        if (oldest.done) break
        runs.delete(oldest.value)
      }
      return run
    })
    inflight.set(key, task)
    try {
      return await task
    } finally {
      inflight.delete(key)
    }
  }
}

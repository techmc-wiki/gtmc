import { SimError } from "../errors"
import type { Pos } from "../wire"

/** `Vec3i#hashCode`, with Java's signed 32-bit overflow. */
export function blockPosHash(p: Pos): number {
  return (Math.imul((p[1] + Math.imul(p[2], 31)) | 0, 31) + p[0]) | 0
}

/**
 * Iteration order of a default `HashMap<BlockPos, V>` (or `HashSet<BlockPos>`) after putting
 * distinct `keys` in this order. Removals never reorder the rest, so callers filter afterwards.
 *
 * Bins are linked lists in insertion order and a resize splits each bin without reordering,
 * so walk the final buckets in order, keeping insertion order within each bucket. Capacity
 * starts at 16 and doubles when size passes 3/4 of it or a put finds 8 nodes in its bin while the table
 * is under 64 (`treeifyBin`). A real tree bin would iterate differently, so it is refused.
 */
export function hashIterationOrder<T>(keys: readonly T[], posOf: (key: T) => Pos): T[] {
  const hashes = keys.map((k) => {
    const h = blockPosHash(posOf(k))
    return h ^ (h >>> 16)
  })
  let capacity = 16
  for (let size = 1; size <= hashes.length; size++) {
    const bucket = hashes[size - 1]! & (capacity - 1)
    let chain = 0
    for (let i = 0; i < size - 1; i++) {
      if ((hashes[i]! & (capacity - 1)) === bucket) chain++
    }
    if (chain >= 8) {
      if (capacity >= 64) {
        throw new SimError("E_ENGINE_FAULT", "Java HashMap tree bin order is not modeled")
      }
      capacity *= 2
    }
    if (size > capacity * 0.75) capacity *= 2
  }
  const mask = capacity - 1
  const starts = new Uint32Array(capacity)
  for (const hash of hashes) starts[hash & mask]!++
  let start = 0
  for (let bucket = 0; bucket < capacity; bucket++) {
    const count = starts[bucket]!
    starts[bucket] = start
    start += count
  }
  const ordered: T[] = []
  for (let i = 0; i < keys.length; i++) ordered[starts[hashes[i]! & mask]!++] = keys[i]!
  return ordered
}

import { expect, it } from "vite-plus/test"

import { SimError } from "../src/errors"
import type { Pos } from "../src/wire"
import { JavaHashMap, JavaHashSet } from "../src/world/java"

const x = (n: number): Pos => [n, 0, 0]

it("replaces equal positions in place and preserves list-bin order on removal", () => {
  const map = new JavaHashMap<string | undefined>()
  map.set(x(16), "first")
  map.set(x(0), "second")
  map.set(x(32), "third")
  map.set(x(1), "other bin")
  map.set(x(16), undefined)
  expect(map.has(x(16))).toBe(true)
  expect([...map]).toEqual([
    [x(16), undefined],
    [x(0), "second"],
    [x(32), "third"],
    [x(1), "other bin"],
  ])
  expect(map.delete(x(0))).toBe(true)
  expect(map.delete(x(0))).toBe(false)
  expect([...map.keys()]).toEqual([x(16), x(32), x(1)])
})

it("links tree insertions after their parent and rebuilds only the large side of a resize split", () => {
  const map = new JavaHashMap<number>()
  const insert = (i: number) => map.set(x(64 * i), i)
  const bin = () => [...map.keys()].filter(([a]) => a % 64 === 0).map(([a]) => a / 64)
  for (let i = 1; i <= 25; i++) map.set(x(i), i) // Grow to 64 before treeification.
  for (const i of [0, 1, 2, 3, 4, 6, 7, 8, 10]) insert(i)
  // Nine ascending inserts rotate the fourth node (3) to the root, then move it to the front.
  expect(bin()).toEqual([3, 0, 1, 2, 4, 6, 7, 8, 10])
  insert(5) // Right child of 4; splice after 4, not at the end.
  insert(12) // Right child of 10; recolor but keep 3 at the root.
  expect(bin()).toEqual([3, 0, 1, 2, 4, 5, 6, 7, 8, 10, 12])
  for (let i = 26; i <= 38; i++) map.set(x(i), i) // 49th entry grows the table to 128.
  // Bit 64 separates the odd indices. Those four stay in chain order; seven ascending
  // evens rebuild as a tree, rotating 2 to the root. Its left child has no left child,
  // so removing 2 untreeifies the evens without moving another key to the front.
  expect(bin()).toEqual([2, 0, 4, 6, 8, 10, 12, 3, 1, 5, 7])
  expect(map.get(x(64 * 10))).toBe(10)
  expect(map.delete(x(64 * 2))).toBe(true)
  expect(bin()).toEqual([0, 4, 6, 8, 10, 12, 3, 1, 5, 7])
  map.set([128, -31, 1], 64) // Same hash as x(128); deleted above, not a collision.
  map.set([0, -31, 1], 0) // Same hash as x(0); the low bin is now a list.
  expect(map.get(x(0))).toBe(0)
  expect(map.get([0, -31, 1])).toBe(0)
})

it("moves the new root to the front on delete, but not on takeFirst", () => {
  const direct = new JavaHashSet()
  const iterator = new JavaHashSet()
  for (let i = 0; i < 11; i++) {
    direct.add(x(64 * i))
    iterator.add(x(64 * i))
  }
  // Inserts 9 and 10 grow the table; insert 11 treeifies it and promotes 3 to the front.
  // Removing 3 replaces it in the tree with successor 4. Only delete moves 4 in the chain.
  expect(direct.first()).toEqual(x(64 * 3))
  expect(direct.delete(x(64 * 3))).toBe(true)
  expect([...direct]).toEqual([4, 0, 1, 2, 5, 6, 7, 8, 9, 10].map((i) => x(64 * i)))
  expect(iterator.takeFirst()).toEqual(x(64 * 3))
  expect([...iterator]).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10].map((i) => x(64 * i)))
  expect(iterator.takeFirst()).toEqual(x(0))
  expect(iterator.has(x(64 * 4))).toBe(true)
  expect(iterator.has(x(0))).toBe(false)
})

it("rejects identity-based ordering when putting or treeifying distinct equal-hash keys", () => {
  const set = new JavaHashSet()
  for (let i = 0; i < 11; i++) set.add(x(64 * i))
  const collision = [0, -31, 1] satisfies Pos
  const error = new SimError(
    "E_UNSUPPORTED_MECHANISM",
    "Vanilla HashMap tree-bin order is nondeterministic for distinct BlockPos keys with equal hashes",
  )
  expect(() => set.add(collision)).toThrow(error)
  expect(set.add(x(0))).toBe(false)

  const list = new JavaHashSet()
  list.add(collision)
  for (let i = 0; i < 9; i++) list.add(x(64 * i))
  expect(() => list.add(x(64 * 9))).toThrow(error)
  expect(list.size).toBe(10)
  expect([...list]).toEqual([collision, ...Array.from({ length: 9 }, (_, i) => x(64 * i))])
})

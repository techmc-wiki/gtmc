import { SimError } from "../errors"
import type { Pos } from "../wire"
import { samePos } from "./geometry"

/** `Vec3i#hashCode`, with Java's signed 32-bit overflow. */
export function blockPosHash(p: Pos): number {
  return (Math.imul((p[1] + Math.imul(p[2], 31)) | 0, 31) + p[0]) | 0
}

const TREEIFY_THRESHOLD = 8
const UNTREEIFY_THRESHOLD = 6
const MIN_TREEIFY_CAPACITY = 64
const remove = Symbol()

const spread = (pos: Pos) => {
  const hash = blockPosHash(pos)
  return hash ^ (hash >>> 16)
}

type Side = "left" | "right"
const opposite = (side: Side): Side => (side === "left" ? "right" : "left")
const branch = (hash: number, parentHash: number): Side => (hash < parentHash ? "left" : "right")

class Entry<V> {
  next?: Entry<V>
  prev?: Entry<V>
  parent?: Entry<V>
  left?: Entry<V>
  right?: Entry<V>
  red = false
  tree = false // Only the bin head records the bin type; it need not be the tree root.

  constructor(
    readonly hash: number,
    readonly pos: Pos,
    public value: V,
  ) {}

  root(): Entry<V> {
    if (!this.parent) return this
    let node = this.parent
    while (node.parent) node = node.parent
    return node
  }

  matches(hash: number, pos: Pos): boolean {
    return this.hash === hash && samePos(this.pos, pos)
  }
}

/** With distinct hashes, the search ends at the match or the parent for an insertion. */
function treePlace<V>(first: Entry<V>, hash: number): Entry<V> {
  let node = first.root()
  while (node.hash !== hash) {
    const next = node[branch(hash, node.hash)]
    if (!next) break
    node = next
  }
  return node
}

function find<V>(first: Entry<V> | undefined, hash: number, pos: Pos): Entry<V> | undefined {
  if (first?.tree) {
    const node = treePlace(first, hash)
    return node.matches(hash, pos) ? node : undefined
  }
  for (let node = first; node; node = node.next) if (node.matches(hash, pos)) return node
}

/** `java.util.HashMap<BlockPos, V>` (OpenJDK 17), in entrySet order. */
export class JavaHashMap<V> {
  #table: (Entry<V> | undefined)[] = []
  #size = 0

  get size(): number {
    return this.#size
  }

  #find(pos: Pos): Entry<V> | undefined {
    const hash = spread(pos)
    return find(this.#table[hash & (this.#table.length - 1)], hash, pos)
  }

  get(pos: Pos): V | undefined {
    return this.#find(pos)?.value
  }

  has(pos: Pos): boolean {
    return this.#find(pos) !== undefined
  }

  set(pos: Pos, value: V): void {
    const capacity = this.#table.length || (this.#table.length = 16)
    const hash = spread(pos)
    const index = hash & (capacity - 1)
    const first = this.#table[index]
    if (!first) {
      this.#table[index] = new Entry(hash, pos, value)
    } else if (first.tree) {
      const parent = treePlace(first, hash)
      if (parent.matches(hash, pos)) {
        parent.value = value
        return
      }
      const node = new Entry(hash, pos, value)
      this.#insertTree(parent, node)
      node.next = parent.next
      if (node.next) node.next.prev = node
      node.prev = parent
      parent.next = node
      this.#moveRootToFront(index, first)
    } else {
      let tail = first
      let count = 1
      for (;;) {
        if (tail.matches(hash, pos)) {
          tail.value = value
          return
        }
        if (!tail.next) break
        tail = tail.next
        count++
      }
      const node = new Entry(hash, pos, value)
      if (count >= TREEIFY_THRESHOLD && capacity >= MIN_TREEIFY_CAPACITY) {
        this.#treeify(index, first, node)
      } else {
        tail.next = node
        node.prev = tail
        if (count >= TREEIFY_THRESHOLD) this.#resize()
      }
    }
    if (++this.#size > this.#table.length * 0.75) this.#resize()
  }

  delete(pos: Pos): boolean {
    return this[remove](pos, true)
  }

  [remove](pos: Pos, movable: boolean): boolean {
    const hash = spread(pos)
    const index = hash & (this.#table.length - 1)
    const first = this.#table[index]
    if (!first) return false
    const node = find(first, hash, pos)
    if (!node) return false
    this.#unlink(index, node)
    const head = this.#table[index]
    if (first.tree && head) this.#removeTree(index, first.root(), head, node, movable)
    this.#size--
    return true
  }

  *#entries(): Generator<Entry<V>> {
    for (let i = 0; i < this.#table.length; i++) {
      for (let node = this.#table[i]; node; node = node.next) yield node
    }
  }

  *[Symbol.iterator](): IterableIterator<[Pos, V]> {
    for (const { pos, value } of this.#entries()) yield [pos, value]
  }

  *keys(): IterableIterator<Pos> {
    for (const { pos } of this.#entries()) yield pos
  }

  #resize(): void {
    const old = this.#table
    const bit = old.length
    const table: (Entry<V> | undefined)[] = []
    table.length = bit * 2
    this.#table = table
    for (let i = 0; i < bit; i++) {
      const first = old[i]
      if (!first) continue
      if (!first.next) {
        table[first.hash & (table.length - 1)] = first
        continue
      }
      let loTail: Entry<V> | undefined
      let hiTail: Entry<V> | undefined
      let loCount = 0
      let hiCount = 0
      for (let node: Entry<V> | undefined = first; node;) {
        const next: Entry<V> | undefined = node.next
        node.next = undefined
        if ((node.hash & bit) === 0) {
          node.prev = loTail
          if (loTail) loTail.next = node
          else table[i] = node
          loTail = node
          loCount++
        } else {
          node.prev = hiTail
          if (hiTail) hiTail.next = node
          else table[i + bit] = node
          hiTail = node
          hiCount++
        }
        node = next
      }
      if (!first.tree) continue
      const lo = table[i]
      const hi = table[i + bit]
      if (lo && loCount <= UNTREEIFY_THRESHOLD) this.#untreeify(lo)
      else if (lo && hi) this.#treeify(i, lo)
      if (hi && hiCount <= UNTREEIFY_THRESHOLD) this.#untreeify(hi)
      else if (hi && lo) this.#treeify(i + bit, hi)
    }
  }

  #treeify(index: number, first: Entry<V>, appended?: Entry<V>): void {
    first.parent = first.left = first.right = undefined
    first.red = false
    let tail = first
    for (let node = first.next; node; node = node.next) {
      node.left = node.right = undefined
      this.#insertTree(treePlace(first, node.hash), node)
      tail = node
    }
    if (appended) {
      this.#insertTree(treePlace(first, appended.hash), appended)
      tail.next = appended
      appended.prev = tail
    }
    first.tree = true
    this.#moveRootToFront(index, first)
  }

  #untreeify(first: Entry<V>): void {
    first.tree = false
    for (let node: Entry<V> | undefined = first; node; node = node.next) {
      node.parent = node.left = node.right = undefined
    }
  }

  #unlink(index: number, node: Entry<V>): void {
    const { prev, next } = node
    if (prev) prev.next = next
    else this.#table[index] = next
    if (next) next.prev = prev
  }

  #moveRootToFront(index: number, first: Entry<V>): void {
    const root = first.root()
    if (root === first) return
    this.#unlink(index, root)
    first.tree = false
    first.prev = root
    root.prev = undefined
    root.next = first
    root.tree = true
    this.#table[index] = root
  }

  #replace(node: Entry<V>, replacement?: Entry<V>): void {
    const { parent } = node
    if (parent) parent[parent.left === node ? "left" : "right"] = replacement
    if (replacement) replacement.parent = parent
  }

  #rotate(node: Entry<V>, promote: Entry<V>, side: Side): void {
    const other = opposite(side)
    const child = promote[other]
    node[side] = child
    if (child) child.parent = node
    this.#replace(node, promote)
    if (!promote.parent) promote.red = false
    promote[other] = node
    node.parent = promote
  }

  #insertTree(parent: Entry<V>, node: Entry<V>): void {
    if (parent.hash === node.hash) {
      throw new SimError(
        "E_UNSUPPORTED_MECHANISM",
        "Vanilla HashMap tree-bin order is nondeterministic for distinct BlockPos keys with equal hashes",
      )
    }
    parent[branch(node.hash, parent.hash)] = node
    node.parent = parent
    node.red = true
    while (node.parent?.red) {
      let p = node.parent
      const grandparent = p.parent
      if (!grandparent) break
      const side = grandparent.left === p ? "left" : "right"
      const other = opposite(side)
      const uncle = grandparent[other]
      if (uncle?.red) {
        uncle.red = p.red = false
        grandparent.red = true
        node = grandparent
      } else {
        if (node === p[other]) {
          this.#rotate(p, node, other)
          p = node
        }
        p.red = false
        grandparent.red = true
        this.#rotate(grandparent, p, side)
        return
      }
    }
    if (!node.parent) node.red = false
  }

  #removeTree(
    index: number,
    root: Entry<V>,
    first: Entry<V>,
    node: Entry<V>,
    movable: boolean,
  ): void {
    if (movable && (!root.right || !root.left?.left)) {
      this.#untreeify(first)
      return
    }
    first.tree = true
    const { left, right } = node
    let replacement = left ?? right ?? node
    if (left && right) {
      // Swap tree positions, not entries in the iteration chain.
      let successor = right
      let parent = node
      while (successor.left) {
        parent = successor
        successor = successor.left
      }
      const successorRight = successor.right
      const red = successor.red
      successor.red = node.red
      node.red = red
      this.#replace(node, successor)
      if (parent === node) {
        successor.right = node
        node.parent = successor
      } else {
        parent.left = node
        node.parent = parent
        successor.right = right
        right.parent = successor
      }
      successor.left = left
      left.parent = successor
      node.left = undefined
      node.right = successorRight
      if (successorRight) successorRight.parent = node
      replacement = successorRight ?? node
    }
    if (replacement !== node) {
      this.#replace(node, replacement)
      if (!replacement.parent) replacement.red = false
      node.left = node.right = node.parent = undefined
    }
    if (!node.red) this.#balanceDeletion(replacement)
    if (replacement === node) this.#replace(node)
    if (movable) this.#moveRootToFront(index, first)
  }

  #balanceDeletion(node: Entry<V>): void {
    while (node.parent && !node.red) {
      const parent = node.parent
      const side = parent.left === node ? "left" : "right"
      const other = opposite(side)
      let sibling = parent[other]
      if (sibling?.red) {
        sibling.red = false
        parent.red = true
        this.#rotate(parent, sibling, other)
        sibling = parent[other]
      }
      if (!sibling) {
        node = parent
        continue
      }
      const near = sibling[side]
      let far = sibling[other]
      if (!near?.red && !far?.red) {
        sibling.red = true
        node = parent
        continue
      }
      if (!far?.red && near?.red) {
        near.red = false
        sibling.red = true
        this.#rotate(sibling, near, side)
        sibling = near
        far = sibling[other]
      }
      sibling.red = parent.red
      if (far) far.red = false
      parent.red = false
      this.#rotate(parent, sibling, other)
      return
    }
    node.red = false
  }
}

/** `java.util.HashSet<BlockPos>`, backed by a `JavaHashMap`. */
export class JavaHashSet {
  #map = new JavaHashMap<true>()

  get size(): number {
    return this.#map.size
  }

  add(pos: Pos): boolean {
    const before = this.#map.size
    this.#map.set(pos, true)
    return this.#map.size !== before
  }

  delete(pos: Pos): boolean {
    return this.#map.delete(pos)
  }

  has(pos: Pos): boolean {
    return this.#map.has(pos)
  }

  first(): Pos | undefined {
    const next = this.#map.keys().next()
    return next.done ? undefined : next.value
  }

  takeFirst(): Pos | undefined {
    const pos = this.first()
    if (pos) this.#map[remove](pos, false)
    return pos
  }

  [Symbol.iterator](): IterableIterator<Pos> {
    return this.#map.keys()
  }
}

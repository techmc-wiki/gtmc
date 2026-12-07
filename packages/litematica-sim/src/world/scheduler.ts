import type { LocalOrigin, Priority } from "../wire"

export interface ScheduledTick {
  readonly cell: number
  readonly type: number
  readonly triggerTick: number
  readonly priority: Priority
  readonly subTickOrder: number
  readonly origin: LocalOrigin
}

/** `OrderedTick.TRIGGER_TICK_COMPARATOR`. */
export function compareWaiting(a: ScheduledTick, b: ScheduledTick): number {
  return a.triggerTick - b.triggerTick || a.priority - b.priority || a.subTickOrder - b.subTickOrder
}

/**
 * The single waiting heap that stands in for vanilla's chunk-level queues plus the world-level
 * due index. With one logical chunk the two are equivalent: pops come out in comparator order.
 * `waiting` answers `isQueued`; `readyKeys` answers `isTicking` for the collected batch.
 */
export class ScheduledQueue {
  private readonly heap: ScheduledTick[] = []
  private readonly waiting = new Map<number, ScheduledTick>()
  readonly readyKeys = new Set<number>()

  constructor(private readonly typeCount: number) {}

  key(cell: number, type: number): number {
    return cell * this.typeCount + type
  }

  get size(): number {
    return this.heap.length
  }

  waitingItem(cell: number, type: number): ScheduledTick | undefined {
    return this.waiting.get(this.key(cell, type))
  }

  /** Returns `false` when the `(pos, type)` key is already waiting (vanilla drops the request). */
  schedule(item: ScheduledTick): boolean {
    const key = this.key(item.cell, item.type)
    if (this.waiting.has(key)) return false
    this.waiting.set(key, item)
    const heap = this.heap
    heap.push(item)
    let i = heap.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (compareWaiting(heap[parent]!, item) <= 0) break
      heap[i] = heap[parent]!
      i = parent
    }
    heap[i] = item
    return true
  }

  peek(): ScheduledTick | undefined {
    return this.heap[0]
  }

  /** Pops the head and moves its key from the waiting set to the ready set. */
  pop(): ScheduledTick {
    const heap = this.heap
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length > 0) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        if (l >= heap.length) break
        const r = l + 1
        const child = r < heap.length && compareWaiting(heap[r]!, heap[l]!) < 0 ? r : l
        if (compareWaiting(heap[child]!, last) >= 0) break
        heap[i] = heap[child]!
        i = child
      }
      heap[i] = last
    }
    const key = this.key(top.cell, top.type)
    this.waiting.delete(key)
    this.readyKeys.add(key)
    return top
  }

  /** All waiting items in comparator order, for checkpoints. */
  sorted(): ScheduledTick[] {
    return this.heap.toSorted(compareWaiting)
  }
}

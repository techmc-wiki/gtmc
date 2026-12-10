import type { TraceParamsMap, TraceViewFrame, TraceViewNode } from "./trace-view"
import type { Pos, Priority, SnapshotBlockEvent, SnapshotTick, Step } from "./types"

/** Queues a run starts from: the start node's snapshot fields, empty when absent. */
export type QueueSeed = {
  blockTicks: readonly SnapshotTick[]
  blockEvents: readonly SnapshotBlockEvent[]
}

export type QueuedTickStatus = "waiting" | "collected" | "running" | "done" | "skipped" | "cut"
export type QueuedBlockEventStatus = "waiting" | "running" | "done" | "failed" | "skipped"

/** One queued item, by queue and registration order. */
export type QueueRef = { queue: "tick" | "blockEvent"; order: number }

/** A registration made while an item executed; a duplicate names the item already queued. */
export type QueueAdd = QueueRef & { result: "added" | "duplicate"; step: number }

/** Fields every queued item carries. */
type QueuedBase = {
  pos: Pos
  block: string
  /** Registration order in this run, from 1; seeded items take the lowest numbers. */
  order: number
  /** Step index of the enqueue; null for an item seeded from the start node. */
  enqueuedAt: number | null
  /** Game tick of the enqueue; null for a seeded item. */
  addedTick: number | null
  /** The item whose execution registered this one; null when seeded or registered outside one. */
  addedBy: QueueRef | null
  /** Registrations made while this item executed, in step order, duplicates included. */
  adds: QueueAdd[]
  /** Game tick the item runs in: fixed once collected or registered, projected while waiting. */
  runTick: number
  /** Step index of the execute.begin, skip or cut that removed it from the queue; null while queued. */
  executedAt: number | null
}

export type QueuedTick = QueuedBase & {
  dueTick: number
  priority: Priority
  status: QueuedTickStatus
}

export type QueuedBlockEvent = QueuedBase & {
  eventType: number
  data: number
  status: QueuedBlockEventStatus
}

export type QueueState = {
  /** Vanilla pop order: due tick, then priority, then registration order. */
  ticks: QueuedTick[]
  /** FIFO order. */
  blockEvents: QueuedBlockEvent[]
  /** The step is a rejected duplicate registration of this item, by queue and order. */
  duplicate: QueueRef | null
}

export interface QueueTimeline {
  /**
   * Queues after `steps[index]` is applied; `-1` is the seed. Items that finished
   * stay, with their final status, until a step of a later game tick is applied.
   */
  at(index: number): QueueState
}

function tickKey(pos: Pos, block: string): string {
  return `${pos.join()},${block}`
}

function blockEventKey(pos: Pos, block: string, eventType: number, data: number): string {
  return `${tickKey(pos, block)},${eventType},${data}`
}

function eventKey(tick: number, seq: number): string {
  return `${tick},${seq}`
}

function nextCollect(step: Step): number {
  // The scheduler's collection pass is still open only in this phase.
  return step.phase === "blockTicks.collect" ? step.tick : step.tick + 1
}

/**
 * Replays the queue-changing steps of one run over its seed.
 *
 * Steps give the order; the run's unprojected trace view supplies the parameters
 * steps do not carry (due tick, priority, block event type and data, handled).
 * An item is `running` from its execute.begin step until its execute.end step.
 */
export function buildQueueTimeline(
  seed: QueueSeed,
  steps: readonly Step[],
  view: readonly TraceViewFrame[],
): QueueTimeline {
  const tickParams = new Map<string, TraceParamsMap["tileTick.enqueue"]>()
  const blockEventParams = new Map<string, { eventType: number; data: number; handled?: boolean }>()
  function indexNodes(nodes: readonly TraceViewNode[]) {
    for (const node of nodes) {
      switch (node.key) {
        case "tileTick.enqueue":
          for (const [tick, seq] of node.eventIds) tickParams.set(eventKey(tick, seq), node.params)
          break
        case "blockEvent.enqueue":
        case "blockEvent.duplicate":
        case "blockEvent.skip":
        case "blockEvent.execute.begin":
          for (const [tick, seq] of node.eventIds) {
            blockEventParams.set(eventKey(tick, seq), node.params)
          }
          break
      }
      indexNodes(node.children)
    }
  }
  for (const frame of view) indexNodes(frame.roots)

  const waitingTicks = new Map<string, QueuedTick>()
  const collectedTicks = new Map<string, QueuedTick>()
  const waitingBlockEvents = new Map<string, QueuedBlockEvent>()
  const finishedTicks: QueuedTick[] = []
  const finishedBlockEvents: QueuedBlockEvent[] = []
  let runningTick: QueuedTick | undefined
  let runningBlockEvent: QueuedBlockEvent | undefined
  let blockEventOutcome: "done" | "failed"
  let tickOrder: number
  let blockEventOrder: number
  let duplicate: QueueState["duplicate"]
  let folded: number

  function reset() {
    waitingTicks.clear()
    for (const [i, [pos, block, dueTick, priority]] of seed.blockTicks.entries()) {
      waitingTicks.set(tickKey(pos, block), {
        pos,
        block,
        dueTick,
        priority,
        order: i + 1,
        enqueuedAt: null,
        addedTick: null,
        addedBy: null,
        adds: [],
        runTick: dueTick,
        executedAt: null,
        status: "waiting",
      })
    }
    waitingBlockEvents.clear()
    for (const [i, [pos, block, eventType, data]] of seed.blockEvents.entries()) {
      waitingBlockEvents.set(blockEventKey(pos, block, eventType, data), {
        pos,
        block,
        eventType,
        data,
        order: i + 1,
        enqueuedAt: null,
        addedTick: null,
        addedBy: null,
        adds: [],
        runTick: 1,
        executedAt: null,
        status: "waiting",
      })
    }
    collectedTicks.clear()
    finishedTicks.length = 0
    finishedBlockEvents.length = 0
    runningTick = undefined
    runningBlockEvent = undefined
    tickOrder = seed.blockTicks.length
    blockEventOrder = seed.blockEvents.length
    duplicate = null
    folded = -1
  }

  function runningRef(): QueueRef | null {
    if (runningTick) return { queue: "tick", order: runningTick.order }
    if (runningBlockEvent) return { queue: "blockEvent", order: runningBlockEvent.order }
    return null
  }

  function recordAdd(
    queue: QueueRef["queue"],
    order: number,
    result: QueueAdd["result"],
    step: number,
  ) {
    const running = runningTick ?? runningBlockEvent
    if (running) running.adds.push({ queue, order, result, step })
  }

  function apply(step: Step, index: number) {
    duplicate = null
    switch (step.kind) {
      case "tileTick.enqueue": {
        const { dueTick, priority } = tickParams.get(eventKey(step.tick, step.seq))!
        const { pos, block } = step
        waitingTicks.set(tickKey(pos!, block!), {
          pos: pos!,
          block: block!,
          dueTick,
          priority,
          order: ++tickOrder,
          enqueuedAt: index,
          addedTick: step.tick,
          addedBy: runningRef(),
          adds: [],
          runTick: dueTick,
          executedAt: null,
          status: "waiting",
        })
        recordAdd("tick", tickOrder, "added", index)
        break
      }
      case "tileTick.duplicate": {
        const item = waitingTicks.get(tickKey(step.pos!, step.block!))!
        duplicate = { queue: "tick", order: item.order }
        recordAdd("tick", item.order, "duplicate", index)
        break
      }
      case "tileTick.dequeue": {
        const key = tickKey(step.pos!, step.block!)
        const item = waitingTicks.get(key)!
        waitingTicks.delete(key)
        collectedTicks.set(key, { ...item, runTick: step.tick, status: "collected" })
        break
      }
      case "tileTick.execute.begin":
      case "tileTick.skip":
      case "tileTick.cut": {
        const key = tickKey(step.pos!, step.block!)
        const queue = step.kind === "tileTick.cut" ? waitingTicks : collectedTicks
        const item = queue.get(key)!
        queue.delete(key)
        if (step.kind === "tileTick.execute.begin") {
          runningTick = { ...item, adds: [], executedAt: index, status: "running" }
        } else {
          const status = step.kind === "tileTick.skip" ? "skipped" : "cut"
          const runTick =
            status === "cut" ? Math.max(item.dueTick, nextCollect(step)) : item.runTick
          finishedTicks.push({ ...item, runTick, executedAt: index, status })
        }
        break
      }
      case "tileTick.execute.end":
        finishedTicks.push({ ...runningTick!, status: "done" })
        runningTick = undefined
        break
      case "blockEvent.enqueue":
      case "blockEvent.duplicate":
      case "blockEvent.skip":
      case "blockEvent.execute.begin": {
        const { eventType, data, handled } = blockEventParams.get(eventKey(step.tick, step.seq))!
        const { pos, block } = step
        const key = blockEventKey(pos!, block!, eventType, data)
        if (step.kind === "blockEvent.enqueue") {
          const { phase, tick } = step
          const afterBlockEvents =
            phase === "between_ticks" || phase === "entities" || phase === "blockEntities"
          waitingBlockEvents.set(key, {
            pos: pos!,
            block: block!,
            eventType,
            data,
            order: ++blockEventOrder,
            enqueuedAt: index,
            addedTick: tick,
            addedBy: runningRef(),
            adds: [],
            runTick: afterBlockEvents ? tick + 1 : tick,
            executedAt: null,
            status: "waiting",
          })
          recordAdd("blockEvent", blockEventOrder, "added", index)
        } else {
          const item = waitingBlockEvents.get(key)!
          if (step.kind === "blockEvent.duplicate") {
            duplicate = { queue: "blockEvent", order: item.order }
            recordAdd("blockEvent", item.order, "duplicate", index)
          } else {
            waitingBlockEvents.delete(key)
            if (step.kind === "blockEvent.skip") {
              finishedBlockEvents.push({ ...item, executedAt: index, status: "skipped" })
            } else {
              runningBlockEvent = { ...item, adds: [], executedAt: index, status: "running" }
              blockEventOutcome = handled === false ? "failed" : "done"
            }
          }
        }
        break
      }
      case "blockEvent.execute.end":
        finishedBlockEvents.push({ ...runningBlockEvent!, status: blockEventOutcome })
        runningBlockEvent = undefined
        break
    }
  }

  reset()
  return {
    at(index) {
      if (index < folded) reset()
      for (let i = folded + 1; i <= index; i++) {
        const step = steps[i]
        if (i > 0 && step.tick > steps[i - 1].tick) {
          finishedTicks.length = 0
          finishedBlockEvents.length = 0
        }
        apply(step, i)
      }
      folded = index
      const collect = index === -1 ? 1 : nextCollect(steps[index])
      const ticks = [...collectedTicks.values(), ...finishedTicks]
      for (const item of waitingTicks.values()) {
        ticks.push(item.dueTick >= collect ? item : { ...item, runTick: collect })
      }
      // Only running items have appendable adds; earlier playback states must not share them.
      if (runningTick) ticks.push({ ...runningTick, adds: [...runningTick.adds] })
      ticks.sort((a, b) => a.dueTick - b.dueTick || a.priority - b.priority || a.order - b.order)
      // FIFO removals are always a prefix of registration order.
      const blockEvents = [...finishedBlockEvents]
      if (runningBlockEvent) {
        blockEvents.push({ ...runningBlockEvent, adds: [...runningBlockEvent.adds] })
      }
      for (const item of waitingBlockEvents.values()) blockEvents.push(item)
      return { ticks, blockEvents, duplicate }
    },
  }
}

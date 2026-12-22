/* eslint-disable unicorn/require-post-message-target-origin -- Dedicated workers have no target origin. */

import { indexTraceBlocks } from "../artifacts/block-index"
import { SimError } from "../errors"
import { type Blueprint, decodeLitematic } from "../import/litematic"
import { parseSidecar } from "../import/sidecar"
import {
  buildSteps,
  buildTrace,
  buildTraceView,
  type DoorHalf,
  type Pos,
  type QueueSeed,
} from "../wire"
import { LIVE_LEAD } from "../wire/live"
import type { ActionInput } from "../world/world"
import { prepareLive, resolveLiveClick } from "./context"
import type { LiveProjection, PageMessage, WorkerMessage, WorkerWindow } from "./protocol"
import { LiveSession, type LiveTick } from "./session"

function project(
  { tick, click, frame }: LiveTick,
  blueprint: Blueprint,
  placementOffset: Pos,
): LiveProjection {
  const core = {
    entryFrame: click?.core ?? { delta: [], writes: [], effects: [] },
    frames: [frame.core],
  }
  const events = { entryFrame: click?.events ?? [], frames: [frame.events] }
  const blockIndexes = indexTraceBlocks(
    [events.entryFrame, frame.events],
    blueprint,
    placementOffset,
  )
  const trace = buildTrace(core, events, { placementOffset, blockIndexes })
  // Only the frame indices are local. Event IDs, origins and scheduled ticks use game time.
  for (const header of trace) header.tick += tick - 1
  return {
    tick,
    core,
    steps: buildSteps(trace),
    view: buildTraceView(trace),
  }
}

export function startWorker(scope: {
  postMessage(message: WorkerMessage): void
  onmessage: ((event: Omit<MessageEvent, "data"> & { data: PageMessage }) => void) | null
}): void {
  let session: LiveSession | undefined
  let blueprint: Blueprint
  let placementOffset: Pos
  let actions = new Map<string, ActionInput>()
  let doors = new Map<string, Record<DoorHalf, Pos>>()
  let played = 0
  let scheduled = false
  let published: WorkerWindow | undefined
  let stats: ReturnType<typeof setInterval> | undefined
  let computed = 0
  let measuredAt = 0

  function postWindow(current: LiveSession): void {
    const window: WorkerWindow = { ...current.window(), waiting: current.waiting }
    if (
      window.oldest === published?.oldest &&
      window.newest === published.newest &&
      window.waiting === published.waiting
    ) {
      return
    }
    published = window
    scope.postMessage({ type: "window", ...window })
  }

  function postFailure(error: unknown, tick: number): void {
    if (!(error instanceof SimError)) throw error
    scope.postMessage({
      type: "failed",
      tick,
      code: error.code,
      message: error.message.slice(error.code.length + 2),
      details: error.details,
    })
  }

  function schedule(): void {
    if (
      scheduled ||
      !session ||
      session.failure ||
      session.frontier >= played + LIVE_LEAD ||
      session.waiting
    ) {
      return
    }
    scheduled = true
    setTimeout(pump, 0)
  }

  function pump(): void {
    scheduled = false
    if (!session || session.failure) return
    const current = session
    const items: Extract<WorkerMessage, { type: "ticks" }>["items"] = []
    let failure: SimError | null = null
    while (current.frontier < played + LIVE_LEAD && !current.waiting) {
      try {
        const detail = current.frontierDetail()
        const item = current.advance()
        items.push(
          detail
            ? {
                ...item,
                detail: { ...detail, projection: project(item, blueprint, placementOffset) },
              }
            : item,
        )
      } catch (error) {
        if (!(error instanceof SimError)) throw error
        failure = error
        break
      }
    }
    if (items.length) {
      computed += items.length
      scope.postMessage({ type: "ticks", items })
    }
    postWindow(current)
    if (failure) postFailure(failure, current.frontier + 1)
  }

  // eslint-disable-next-line unicorn/prefer-add-event-listener -- This scope has one message handler.
  scope.onmessage = ({ data }) => {
    if (data.type === "open") {
      session = undefined
      clearInterval(stats)
      stats = undefined
      try {
        const sidecar = parseSidecar(data.sidecar)
        if (sidecar.mode !== "live") {
          throw new SimError("E_INTERACTION_SCHEMA", "expected a live sidecar")
        }
        blueprint = decodeLitematic(data.blueprint)
        placementOffset = sidecar.placementOffset
        const { ctx, cold, doors: halves } = prepareLive(blueprint, sidecar)
        session = new LiveSession(ctx, cold.record(), sidecar.seed)
        actions = new Map()
        doors = halves
        for (const [id, action] of sidecar.actions) {
          actions.set(id, { ...action, id, at: doors.get(id)?.lower ?? action.at })
        }
        played = 0
        published = undefined
        computed = 0
        measuredAt = performance.now()
        stats = setInterval(() => {
          const now = performance.now()
          // A frozen world computes nothing on purpose; a rate would read as a stall.
          if (!session?.waiting) {
            scope.postMessage({ type: "stats", tps: (computed * 1000) / (now - measuredAt) })
          }
          computed = 0
          measuredAt = now
        }, 1000)
        scope.postMessage({
          type: "ready",
          cells: cold.displayCells(),
          bounds: ctx.bounds,
          actions: [...actions.values()],
        })
        postWindow(session)
      } catch (error) {
        postFailure(error, 0)
        return
      }
    } else if (session) {
      switch (data.type) {
        case "played":
          played = data.tick
          break
        case "click": {
          const action = actions.get(data.actionId)!
          session.click(resolveLiveClick(action, doors, data.half))
          break
        }
        case "detail":
          session.setDetail(data.on)
          break
        case "replay": {
          if (data.from <= session.window().oldest) {
            scope.postMessage({ type: "expired", request: "replay", tick: data.from })
            break
          }
          const { from, to, detail } = data
          if (detail) {
            let queueSeed!: QueueSeed
            const items = session.replay(from, to, true, (seed) => {
              queueSeed = seed
            })
            const projections = items.map((item) => project(item, blueprint, placementOffset))
            scope.postMessage({ type: "replayed", detail, from, queueSeed, projections })
          } else {
            scope.postMessage({
              type: "replayed",
              detail,
              from,
              items: session.replay(from, to, false),
            })
          }
          break
        }
        case "snapshot":
          if (data.tick < session.window().oldest) {
            scope.postMessage({ type: "expired", request: "snapshot", tick: data.tick })
            break
          }
          scope.postMessage({
            type: "snapshot",
            tick: data.tick,
            cells: session.snapshot(data.tick),
          })
          break
        case "rewind":
          if (data.tick < session.window().oldest) {
            scope.postMessage({ type: "expired", request: "rewind", tick: data.tick })
            break
          }
          scope.postMessage({ type: "rewound", tick: data.tick, cells: session.rewind(data.tick) })
          // Wait for the page to load the rewound snapshot and send its click.
          played = data.tick - LIVE_LEAD
          postWindow(session)
          break
        case "reset":
          scope.postMessage({ type: "reset", cells: session.reset() })
          played = 0
          computed = 0
          measuredAt = performance.now()
          postWindow(session)
          break
      }
    }
    schedule()
  }
}

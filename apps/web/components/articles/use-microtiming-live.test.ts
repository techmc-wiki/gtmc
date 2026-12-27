import type { LiveTick } from "@gtmc/microtiming/live"
import { expect, it } from "vite-plus/test"

import { clickAtCursor, consumeTick, initialClock, seekCursor } from "./use-microtiming-live"

function tick(number: number): LiveTick {
  return {
    tick: number,
    click: null,
    frame: { core: { delta: [], writes: [], effects: [] }, events: [] },
  }
}

function clock() {
  const state = initialClock()
  state.status = { kind: "running" }
  state.newest = 2
  state.buffer.set(2, tick(2))
  return state
}

it("presents the first tick of a new worker without replaying the old future", () => {
  const previous = clock()
  previous.buffer.set(1, tick(1))
  expect(consumeTick(previous)?.tick).toBe(1)
  expect(consumeTick(previous)?.tick).toBe(2)
  previous.buffer.set(3, tick(3))
  previous.acknowledged = 2
  previous.pending = { kind: "seek", tick: 1 }
  previous.replayFrom = 2
  previous.mode = "event"
  previous.eventFinished = true

  const next = initialClock()
  next.status = { kind: "running" }
  next.buffer.set(1, tick(1))
  expect(next.pending).toBeNull()
  expect(next.replayFrom).toBeNull()
  expect(next.eventFinished).toBe(false)
  expect(next.acknowledged).toBe(0)
  expect(consumeTick(next)?.tick).toBe(1)
  next.buffer.set(2, tick(2))
  expect(consumeTick(next)?.tick).toBe(2)
  expect(consumeTick(next)).toBeUndefined()
})

it("holds at a gap, then presents the buffered ticks in order", () => {
  const state = clock()
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(0)
  state.buffer.set(1, tick(1))
  expect(consumeTick(state)?.tick).toBe(1)
  expect(consumeTick(state)?.tick).toBe(2)
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(2)
})

it.each([1, 2])("rewinds an explicit seek %i ticks behind the worker before clicking", (gap) => {
  const state = clock()
  state.tick = state.newest = 1 + gap
  state.tick = seekCursor(state, 1)
  expect(clickAtCursor(state, "door", "upper")).toEqual([
    { type: "rewind", tick: 1 },
    { type: "click", actionId: "door", half: "upper" },
  ])
  state.playing = true
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(1)
})

it("leaves the worker's normal lead intact when clicking during playback", () => {
  const state = clock()
  state.buffer.set(1, tick(1))
  expect(consumeTick(state)?.tick).toBe(1)
  expect(clickAtCursor(state, "lever")).toEqual([{ type: "click", actionId: "lever" }])
  expect(consumeTick(state)?.tick).toBe(2)
})

it("does not present pending ticks after failure", () => {
  const state = clock()
  state.tick = 1
  state.status = {
    kind: "failed",
    tick: 3,
    cause: { code: "E_ENGINE_FAULT", message: "failure", details: {} },
  }
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(1)
})

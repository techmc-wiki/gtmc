import type { LiveTick } from "@gtmc/microtiming/live"
import { expect, it } from "vite-plus/test"

import { clickAtCursor, consumeTick, type LiveClock } from "./use-microtiming-live"

function tick(number: number): LiveTick {
  return {
    tick: number,
    click: null,
    frame: { core: { delta: [], writes: [], effects: [] }, events: [] },
  }
}

function clock(): LiveClock {
  return {
    status: { kind: "running" },
    playing: true,
    mode: "tick",
    tick: 0,
    oldest: 0,
    newest: 2,
    waiting: false,
    history: false,
    buffer: new Map([[2, tick(2)]]),
  }
}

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

it("rewinds before posting a click when inspecting history and drops the old future", () => {
  const state = clock()
  state.tick = 1
  state.history = true
  expect(clickAtCursor(state, "door", "upper")).toEqual([
    { type: "rewind", tick: 1 },
    { type: "click", actionId: "door", half: "upper" },
  ])
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(1)
})

it("does not present pending ticks after failure", () => {
  const state = clock()
  state.tick = 1
  state.status = { kind: "failed", code: "E_ENGINE_FAULT", message: "failure", tick: 3 }
  expect(consumeTick(state)).toBeUndefined()
  expect(state.tick).toBe(1)
})

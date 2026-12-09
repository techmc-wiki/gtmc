import type { Core } from "@gtmc/microtiming/wire"
import { describe, expect, test } from "vite-plus/test"

import type { NodePolicy } from "./graph"
import { DEFAULT_LOG_FILTER } from "./log"
import {
  type ActiveRun,
  initialPlayback,
  paceRun,
  phaseOf,
  reduce,
  type RunData,
  type RunProgress,
  shownRun,
  type TrailEdge,
} from "./playback"

const CORE: Core = { entryFrame: { delta: [], writes: [], effects: [] }, frames: [] }

const EDGE: TrailEdge = { id: "1", to: "node-b", branchId: "branch-b", label: "lever" }

function run(branchId = "branch-b"): ActiveRun {
  const data: RunData = { branchId, half: "lower", core: CORE, steps: [], view: [] }
  return paceRun(data, DEFAULT_LOG_FILTER, "en")
}

describe("playback machine", () => {
  test("walks one branch: building, playing, resting", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    expect(state.nodeId).toBe("node-b")
    expect(state.trail).toHaveLength(1)
    expect(state.run.kind).toBe("building")

    const built = run()
    state = reduce(state, { type: "built", attempt: 1, run: built })
    expect(state.run.kind).toBe("playing")
    expect(shownRun(state)).toBe(built)

    state = reduce(state, { type: "ended", attempt: 1 })
    expect(state.run.kind).toBe("resting")
    // The player reports its finish on every frame; the walk must advance once.
    expect(reduce(state, { type: "ended", attempt: 1 })).toBe(state)
  })

  test("ignores a build that a later attempt superseded", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    const second: TrailEdge = { ...EDGE, id: "2", to: "node-c", branchId: "branch-c" }
    state = reduce(state, { type: "begin", edge: second, mode: "tick", attempt: 2 })

    expect(reduce(state, { type: "built", attempt: 1, run: run() })).toBe(state)
    expect(reduce(state, { type: "failed", attempt: 1, error: "late" })).toBe(state)

    state = reduce(state, { type: "built", attempt: 2, run: run("branch-c") })
    expect(state.run.kind).toBe("playing")
    expect(state.trail).toHaveLength(2)
  })

  test("reset clears the walk and keeps the last run for the log", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    const built = run()
    state = reduce(state, { type: "built", attempt: 1, run: built })
    state = reduce(state, { type: "reset", root: "root" })

    expect(state.nodeId).toBe("root")
    expect(state.trail).toEqual([])
    expect(state.run.kind).toBe("idle")
    expect(shownRun(state)).toBe(built)
    // A build still in flight cannot land on the reset walk.
    expect(reduce(state, { type: "ended", attempt: 1 })).toBe(state)
  })

  test("rebuilding keeps the edge and trail for the new mode", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    state = reduce(state, { type: "built", attempt: 1, run: run() })
    state = reduce(state, { type: "rebuild", mode: "event", attempt: 2 })

    expect(state.mode).toBe("event")
    expect(state.trail).toHaveLength(1)
    expect(state.run.kind).toBe("building")
    expect(reduce(state, { type: "built", attempt: 1, run: run() })).toBe(state)

    state = reduce(state, { type: "built", attempt: 2, run: run() })
    expect(state.run.kind).toBe("playing")
  })

  test("a failed build records its error", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    state = reduce(state, { type: "failed", attempt: 1, error: "offline" })

    expect(phaseOf(state.run, null)).toBe("failed")
  })
})

/** A run that reached its last tick, as the node policy sees it. */
function rested(): ActiveRun {
  let state = initialPlayback("root")
  state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
  state = reduce(state, { type: "built", attempt: 1, run: run() })
  state = reduce(state, { type: "ended", attempt: 1 })
  if (state.run.kind !== "resting") throw new Error("expected a resting run")
  return state.run.run
}

describe("phaseOf", () => {
  const actions: NodePolicy = { kind: "actions", actions: [] }
  const next: NodePolicy = { kind: "next", branchId: "b", to: "n" }
  const stop: NodePolicy = { kind: "stop" }

  test("an idle walk waits for input or ends at a stop node", () => {
    const idle = initialPlayback("root").run
    expect(phaseOf(idle, actions)).toBe("waiting")
    expect(phaseOf(idle, stop)).toBe("finished")
  })

  test("a playing scene is playing whatever the node allows", () => {
    let state = initialPlayback("root")
    state = reduce(state, { type: "begin", edge: EDGE, mode: "tick", attempt: 1 })
    state = reduce(state, { type: "built", attempt: 1, run: run() })
    expect(phaseOf(state.run, actions)).toBe("playing")
  })

  test("a rested scene follows its node: actions wait, auto edges keep playing", () => {
    const resting: RunProgress = { kind: "resting", attempt: 1, edge: EDGE, run: rested() }
    expect(phaseOf(resting, actions)).toBe("waiting")
    expect(phaseOf(resting, next)).toBe("playing")
    expect(phaseOf(resting, stop)).toBe("finished")
  })
})

import { describe, expect, it } from "vite-plus/test"

import {
  buildSteps,
  buildTrace,
  buildTraceView,
  type Core,
  type EventBase,
  type PistonRender,
  type Pos,
  type TraceEvent,
  type TraceEventBody,
  type TraceViewNode,
} from "../src/wire"

const pos: Pos = [2, 3, 4]
const motion: PistonRender = {
  kind: "moving_piston",
  pushedState: "minecraft:stone",
  facing: "north",
  extending: true,
  source: false,
  progress: 0,
  lastProgress: 0,
}
const core: Core = {
  entryFrame: { delta: [], writes: [], effects: [] },
  frames: [
    {
      delta: [],
      writes: [],
      effects: [{ type: "noteParticle", pos, note: 7, sourceEventId: [1, 1] }],
    },
  ],
}

function log(tick = 0) {
  const rows: TraceEvent[] = []
  const add = (body: TraceEventBody, links: Partial<EventBase> = {}) => {
    const seq = rows.length
    rows.push({
      tick,
      seq,
      phase: tick ? "blockTicks.run" : "between_ticks",
      parent: null,
      updateEntryId: null,
      fromEventId: null,
      sourcePos: null,
      targetPos: pos,
      ...links,
      ...body,
    })
  }
  return { rows, add }
}

function sample() {
  const entry = log()
  entry.add({
    kind: "action.begin",
    actionId: "press",
    actionType: "button",
    block: "minecraft:stone_button",
  })
  entry.add({
    kind: "world.write",
    before: { state: null },
    after: { state: "minecraft:stone" },
    flags: 2,
  })
  entry.add({
    kind: "pp.call",
    mode: "queued",
    updateCore: null,
    neighborPos: pos,
    neighborState: null,
    directionFromCore: null,
    callbackDirection: "north",
    flags: 2,
    updateDepth: 10,
  })
  entry.add({ kind: "action.end", actionId: "press", result: "CONSUME" })

  const tick = log(1)
  tick.add({
    kind: "ticker.register",
    list: "active",
    replaced: false,
    motion,
  })
  tick.add(
    {
      kind: "blockEvent.execute.begin",
      key: { pos, block: "minecraft:piston", eventType: 0, data: 5 },
      state: "minecraft:piston",
    },
    { phase: "blockEvents" },
  )
  tick.add(
    {
      kind: "blockEvent.execute.end",
      key: { pos, block: "minecraft:piston", eventType: 0, data: 5 },
      handled: true,
    },
    { phase: "blockEvents" },
  )
  tick.add({
    kind: "world.write",
    before: { state: "minecraft:stone" },
    after: { state: "minecraft:dirt" },
    flags: 2,
  })
  tick.add({
    kind: "nc.call",
    sourceBlock: "minecraft:observer",
    updateCore: [2, 4, 4],
    neighborPos: pos,
    callSite: "other",
    except: null,
  })
  return buildTrace(core, { entryFrame: entry.rows, frames: [tick.rows] })
}

function flattenNodes(roots: readonly TraceViewNode[]): TraceViewNode[] {
  const nodes: TraceViewNode[] = []
  const walk = (list: readonly TraceViewNode[]) => {
    for (const node of list) {
      nodes.push(node)
      walk(node.children)
    }
  }
  walk(roots)
  return nodes
}

describe("typed trace view", () => {
  it("carries every interpolated value on the node parameters", () => {
    const frames = sample()
    const nodes = flattenNodes(buildTraceView(frames).flatMap((frame) => frame.roots))
    const byKey = (key: TraceViewNode["key"]) => nodes.find((node) => node.key === key)
    expect(byKey("action.begin")?.params).toEqual({ actionId: "press" })
    expect(byKey("world.write")?.params).toEqual({
      before: null,
      after: "minecraft:stone",
      changed: "minecraft:air → minecraft:stone",
      player: true,
    })
    expect(byKey("pp.call")?.params).toEqual({
      mode: "queued",
      neighborPos: pos,
      neighborState: null,
    })
    expect(byKey("ticker.register")?.params).toEqual({ list: "active", replaced: false })
    expect(byKey("blockEvent.execute.begin")?.params).toEqual({
      eventType: 0,
      data: 5,
      handled: true,
    })
    expect(byKey("nc.call")?.params).toEqual({
      pos: [2, 4, 4],
      source: "minecraft:observer",
      core: true,
    })
    expect(byKey("noteParticle")?.params).toEqual({ note: 7, sourceEventId: [1, 1] })
    expect(byKey("action.begin")?.closing).toBe(true)
    expect(byKey("blockEvent.execute.begin")?.closing).toBe(true)
  })

  it("places particles after their callback and before later block writes", () => {
    const frames = sample()
    const steps = buildSteps(frames)
    expect(steps.map((step) => [step.kind, step.writes])).toEqual([
      ["action.begin", 0],
      ["world.write", 1],
      ["pp.call", 1],
      ["action.end", 1],
      ["ticker.register", 1],
      ["blockEvent.execute.begin", 1],
      ["blockEvent.execute.end", 1],
      ["noteParticle", 1],
      ["world.write", 2],
      ["nc.call", 2],
    ])
    expect(steps.filter((step) => step.kind === "noteParticle")).toEqual([
      {
        tick: 1,
        seq: 5,
        kind: "noteParticle",
        phase: "blockEvents",
        block: "minecraft:piston",
        effective: true,
        pos,
        parent: null,
        writes: 1,
      },
    ])
  })
})

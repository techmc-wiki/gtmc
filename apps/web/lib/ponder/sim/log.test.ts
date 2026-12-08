import type {
  Dir,
  EventId,
  Step,
  TraceViewFrame,
  TraceViewKey,
  TraceViewNode,
} from "@gtmc/microtiming/wire"
import { describe, expect, test } from "vite-plus/test"

import {
  buildLogRows,
  DEFAULT_LOG_FILTER,
  eventKey,
  type LogFilter,
  type LogRow,
  stepVisible,
  visibleEventIds,
} from "./log"

type Params<K extends TraceViewKey> = Extract<TraceViewNode, { key: K }>["params"]

interface NodeExtra {
  block?: TraceViewNode["block"]
  label?: string | null
  effective?: boolean
  eventIds?: EventId[]
  children?: TraceViewNode[]
  summary?: true
  prunable?: true
  failure?: true
  containsFailure?: true
}

function nodeBase(extra: NodeExtra) {
  return {
    block: extra.block ?? null,
    label: extra.label ?? null,
    effective: extra.effective ?? true,
    eventIds: extra.eventIds ?? [],
    children: extra.children ?? [],
    ...(extra.summary ? { summary: true as const } : {}),
    ...(extra.prunable ? { prunable: true as const } : {}),
    ...(extra.failure ? { failure: true as const } : {}),
    ...(extra.containsFailure ? { containsFailure: true as const } : {}),
  }
}

function tickEnqueue(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"tileTick.enqueue"> = { dueTick: 0, delay: 0, priority: 0 }
  return { key: "tileTick.enqueue", params, kind: "tileTick.enqueue", ...nodeBase(extra) }
}

function tickQuery(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"tileTick.query"> = { query: "isQueued", result: false }
  // The package marks this key prunable; the fixture carries the same flag.
  return {
    key: "tileTick.query",
    params,
    kind: "tileTick.query",
    ...nodeBase({ prunable: true, ...extra }),
  }
}

function tickerSkip(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"ticker.skip"> = { reason: "invalid_state" }
  return { key: "ticker.skip", params, kind: "ticker.skip", ...nodeBase(extra) }
}

function blockEnqueue(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"blockEvent.enqueue"> = { eventType: 0, data: 0 }
  return { key: "blockEvent.enqueue", params, kind: "blockEvent.enqueue", ...nodeBase(extra) }
}

function ncCall(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"nc.call"> = { source: "minecraft:stone" }
  return { key: "nc.call", params, kind: "nc.call", ...nodeBase(extra) }
}

function ppCall(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"pp.call"> = {
    mode: "queued",
    neighborPos: [0, 0, 0],
    neighborState: "minecraft:stone",
  }
  return { key: "pp.call", params, kind: "pp.call", ...nodeBase(extra) }
}

function worldWrite(extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"world.write"> = {
    before: "minecraft:stone",
    after: "minecraft:air",
    changed: "",
  }
  return { key: "world.write", params, kind: "world.write", ...nodeBase(extra) }
}

function updateRun(directions: Dir[], extra: NodeExtra = {}): TraceViewNode {
  const params: Params<"update.run"> = { directions }
  return { key: "update.run", params, kind: "update.run", ...nodeBase(extra) }
}

function frame(tick: number, roots: TraceViewNode[]): TraceViewFrame {
  return { tick, player: false, roots }
}

function step(tick: number, seq: number, parent: EventId | null = null): Step {
  return {
    tick,
    seq,
    kind: "world.write",
    block: "minecraft:stone",
    effective: true,
    pos: null,
    parent,
    writes: 0,
  }
}

function filter(overrides: Partial<LogFilter> = {}): LogFilter {
  return {
    ...DEFAULT_LOG_FILTER,
    ...overrides,
    kinds: { ...DEFAULT_LOG_FILTER.kinds, ...overrides.kinds },
  }
}

function ids(rows: readonly LogRow[]): string[] {
  return rows.map((row) => row.id)
}

function keys(rows: readonly LogRow[]): string[] {
  return rows.map((row) => row.node.key)
}

describe("buildLogRows position gating", () => {
  test("hides nodes whose first event is after the current step", () => {
    const view = [
      frame(0, [tickEnqueue({ eventIds: [[0, 0]] }), tickEnqueue({ eventIds: [[0, 1]] })]),
    ]
    const steps = [step(0, 0), step(0, 1)]

    expect(ids(buildLogRows(view, 0, filter(), steps))).toEqual([eventKey([0, 0])])
    expect(ids(buildLogRows(view, 1, filter(), steps))).toEqual([
      eventKey([0, 0]),
      eventKey([0, 1]),
    ])
  })

  test("keeps a node while the position is its own first event", () => {
    const view = [frame(3, [worldWrite({ eventIds: [[3, 7]] })])]
    const steps = [step(3, 7)]

    expect(ids(buildLogRows(view, 0, filter(), steps))).toEqual([eventKey([3, 7])])
  })
})

describe("buildLogRows kind filters", () => {
  const view = [
    frame(0, [
      tickEnqueue({ eventIds: [[0, 0]] }),
      blockEnqueue({ eventIds: [[0, 1]] }),
      ncCall({ eventIds: [[0, 2]] }),
      ppCall({ eventIds: [[0, 3]] }),
      worldWrite({ eventIds: [[0, 4]] }),
    ]),
  ]
  const steps = [0, 1, 2, 3, 4].map((seq) => step(0, seq))

  const cases = [
    ["tick", "tileTick.enqueue"],
    ["blockEvent", "blockEvent.enqueue"],
    ["nc", "nc.call"],
    ["pp", "pp.call"],
    ["write", "world.write"],
  ] as const

  for (const [kind, key] of cases) {
    test(`unchecking ${kind} hides its nodes`, () => {
      const rows = buildLogRows(
        view,
        4,
        filter({ kinds: { ...DEFAULT_LOG_FILTER.kinds, [kind]: false } }),
        steps,
      )
      expect(keys(rows)).not.toContain(key)
      expect(keys(rows)).toContain(kind === "tick" ? "world.write" : "tileTick.enqueue")
    })
  }
})

describe("buildLogRows effective filter", () => {
  test("hides ineffective nodes and promotes their children", () => {
    const child = worldWrite({ eventIds: [[0, 1]] })
    const parent = ncCall({ effective: false, eventIds: [[0, 0]], children: [child] })
    const view = [frame(0, [parent])]
    const steps = [step(0, 0), step(0, 1)]

    const rows = buildLogRows(view, 1, filter(), steps)
    expect(rows.map((row) => [row.id, row.depth])).toEqual([[eventKey([0, 1]), 0]])

    const all = buildLogRows(view, 1, filter({ effective: true }), steps)
    expect(ids(all)).toEqual([eventKey([0, 0]), eventKey([0, 1])])
  })
})

describe("buildLogRows failures", () => {
  test("always shows failures even when every filter drops them", () => {
    const view = [frame(0, [tickerSkip({ failure: true, eventIds: [[0, 0]] })])]
    const rows = buildLogRows(
      view,
      0,
      filter({
        kinds: { tick: false, blockEvent: false, nc: false, pp: false, write: false },
        effective: false,
      }),
      [step(0, 0)],
    )

    expect(keys(rows)).toEqual(["ticker.skip"])
  })

  test("promotes the children of a filtered parent", () => {
    const child = worldWrite({ eventIds: [[0, 1]] })
    const parent = tickEnqueue({ eventIds: [[0, 0]], children: [child] })
    const rows = buildLogRows(
      [frame(0, [parent])],
      1,
      filter({ kinds: { ...DEFAULT_LOG_FILTER.kinds, tick: false } }),
      [step(0, 0), step(0, 1)],
    )

    expect(rows.map((row) => [row.id, row.depth])).toEqual([[eventKey([0, 1]), 0]])
  })
})

describe("buildLogRows detail", () => {
  test("compact hides a summary node and promotes its children", () => {
    const child = worldWrite({ eventIds: [[0, 1]] })
    const summary = updateRun(["north"], {
      summary: true,
      effective: false,
      eventIds: [[0, 0]],
      children: [child],
    })
    const view = [frame(0, [summary])]
    const steps = [step(0, 0), step(0, 1)]

    const compact = buildLogRows(view, 1, filter(), steps)
    expect(keys(compact)).toEqual(["world.write"])
    expect(compact[0]!.depth).toBe(0)

    const full = buildLogRows(view, 1, filter({ detail: "full", effective: true }), steps)
    expect(keys(full)).toEqual(["update.run", "world.write"])
    expect(full.map((row) => row.depth)).toEqual([0, 1])
  })

  test("compact folds every prunable child of one parent into a single row", () => {
    const promoted = worldWrite({ eventIds: [[0, 2]] })
    const first = tickQuery({ eventIds: [[0, 1]], children: [promoted] })
    const second = tickQuery({ eventIds: [[0, 3]] })
    const parent = ncCall({ eventIds: [[0, 0]], children: [first, second] })
    const view = [frame(0, [parent])]
    const steps = [0, 1, 2, 3].map((seq) => step(0, seq))

    const rows = buildLogRows(view, 3, filter(), steps)
    const folded = rows.filter((row) => row.summary === true)
    expect(folded).toHaveLength(1)
    expect(folded[0]!.node).toBe(first)
    expect(folded[0]!.depth).toBe(1)
    expect(rows.filter((row) => row.node === second)).toHaveLength(0)
    expect(rows.map((row) => row.node)).toContain(promoted)

    const visible = visibleEventIds(rows)
    expect(visible.has(eventKey([0, 1]))).toBe(false)
    expect(visible.has(eventKey([0, 2]))).toBe(true)

    const full = buildLogRows(view, 3, filter({ detail: "full" }), steps)
    expect(full.some((row) => row.summary === true)).toBe(false)
    expect(full.map((row) => row.node)).toContain(second)
  })
})

describe("buildLogRows far parents", () => {
  test("pairs a child with a parent from an earlier tick", () => {
    const parent = ncCall({ eventIds: [[0, 0]] })
    const child = worldWrite({ eventIds: [[1, 0]] })
    const view = [frame(0, [parent]), frame(1, [child])]
    const steps = [step(0, 0), step(1, 0, [0, 0])]

    const rows = buildLogRows(view, 1, filter(), steps)
    expect(keys(rows)).toEqual(["nc.call", "world.write", "world.write"])

    const continuation = rows[1]!
    const original = rows[2]!
    expect(continuation.continuationOf).toBe(eventKey([0, 0]))
    expect(continuation.depth).toBe(1)
    expect(original.continuedAt).toBe(continuation.id)
    expect(original.id).toBe(eventKey([1, 0]))
  })

  test("does not repeat a node when the parent is not a visible row", () => {
    const hiddenParent = tickQuery({ eventIds: [[0, 0]] })
    const child = worldWrite({ eventIds: [[1, 0]] })
    const view = [frame(0, [hiddenParent]), frame(1, [child])]
    const steps = [step(0, 0), step(1, 0, [0, 0])]

    const rows = buildLogRows(view, 1, filter(), steps)
    expect(rows.some((row) => row.continuationOf !== undefined)).toBe(false)
    expect(rows.find((row) => row.id === eventKey([1, 0]))?.continuedAt).toBeUndefined()
  })
})

describe("visibleEventIds", () => {
  test("marks hidden nodes' events so stepVisible skips them", () => {
    const child = worldWrite({ eventIds: [[0, 1]] })
    const parent = tickEnqueue({ eventIds: [[0, 0]], children: [child] })
    const rows = buildLogRows(
      [frame(0, [parent])],
      1,
      filter({ kinds: { ...DEFAULT_LOG_FILTER.kinds, tick: false } }),
      [step(0, 0), step(0, 1)],
    )

    const visible = visibleEventIds(rows)
    expect(stepVisible(step(0, 0), visible)).toBe(false)
    expect(stepVisible(step(0, 1), visible)).toBe(true)
  })
})

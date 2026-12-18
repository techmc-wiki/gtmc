import {
  buildSteps,
  buildTrace,
  buildTraceView,
  formatTraceText,
  type EventId,
  type Pos,
  type Step,
  type TraceEvent,
  type TraceEventBody,
  type TraceViewFrame,
  type TraceViewNode,
} from "@gtmc/microtiming/wire"
import { expect, test } from "vite-plus/test"

import {
  buildLogLines,
  copyAsText,
  currentLineIndex,
  DEFAULT_LOG_FILTER,
  type LogFilter,
  type LogLine,
  stepLookup,
} from "./log"

const ALL_KINDS: LogFilter = {
  ...DEFAULT_LOG_FILTER,
  kinds: { tick: true, blockEvent: true, nc: true, pp: true, write: true },
}

function frame(tick: number, roots: TraceViewNode[]): TraceViewFrame {
  return { tick, player: false, roots }
}

const pos: Pos = [0, 0, 0]
const write: TraceEventBody = {
  kind: "world.write",
  before: { state: "minecraft:stone" },
  after: { state: "minecraft:air" },
  flags: 2,
}

function events(tick: number, entries: readonly [TraceEventBody, EventId?][]): TraceEvent[] {
  return entries.map(([body, parent], seq) => ({
    tick,
    seq,
    phase: "between_ticks",
    parent: parent ?? null,
    updateEntryId: null,
    fromEventId: null,
    sourcePos: null,
    targetPos: pos,
    ...body,
  }))
}

const empty = { delta: [], writes: [], effects: [] }
const trace = buildTrace(
  { entryFrame: empty, frames: [empty] },
  {
    entryFrame: events(0, [
      [{ kind: "action.begin", actionId: "use", actionType: "lever", block: "minecraft:lever" }],
      [
        {
          kind: "nc.call",
          except: null,
          sourceBlock: "minecraft:stone",
          updateCore: null,
          neighborPos: pos,
          callSite: "other",
        },
        [0, 0],
      ],
      [write, [0, 1]],
      [{ kind: "action.end", actionId: "use", result: "CONSUME" }],
    ]),
    frames: [events(1, [[write]])],
  },
)
const view = buildTraceView(trace)
const steps = buildSteps(trace)

function textOf(lines: readonly LogLine[]): string {
  return lines.map(({ line }) => `${line.text}\n`).join("")
}

for (const mode of ["compact", "full"] as const) {
  test(`shows and copies CLI ${mode} text verbatim`, () => {
    const filter = mode === "compact" ? ALL_KINDS : { ...ALL_KINDS, detail: mode }
    const expected = mode === "compact" ? formatTraceText(view) : formatTraceText(view, { mode })
    expect(textOf(buildLogLines(view, steps, filter, "zh"))).toBe(expected)
    expect(copyAsText(view, filter, "zh")).toBe(expected)
  })
}

function placedStep(seq: number, kind: Step["kind"]): Step {
  return {
    tick: 0,
    seq,
    kind,
    phase: "between_ticks",
    block: null,
    effective: true,
    pos: null,
    parent: null,
    writes: 0,
  }
}

function placedNode(ids: EventId[], children: TraceViewNode[] = []): TraceViewNode {
  return {
    key: "update.run",
    params: { directions: [] },
    block: null,
    label: null,
    effective: true,
    eventIds: ids,
    children,
  }
}

test("places a queued update where it runs, not where it was queued", () => {
  const lookup = stepLookup([
    placedStep(0, "pp.call"),
    placedStep(1, "update.enqueue"),
    placedStep(2, "world.write"),
    placedStep(3, "pp.respond.begin"),
  ])
  const queuedAndRun = placedNode([
    [0, 0],
    [0, 1],
    [0, 3],
  ])
  expect(lookup.placeOf(queuedAndRun)).toBe(3)
  const runUnderQueue = placedNode([[0, 0]], [placedNode([[0, 1]], [placedNode([[0, 3]])])])
  expect(lookup.placeOf(runUnderQueue)).toBe(3)
  const onlyQueued = placedNode([
    [0, 0],
    [0, 1],
  ])
  expect(lookup.placeOf(onlyQueued)).toBeNull()
})

test("prunes unchecked NC scopes, promotes writes, and hoists failures out of them", () => {
  const base = { block: null, label: null, eventIds: [] }
  const child: TraceViewNode = {
    ...base,
    key: "world.write",
    params: { before: "minecraft:stone", after: "minecraft:air", changed: "" },
    effective: true,
    children: [],
  }
  const parent: TraceViewNode = {
    ...base,
    key: "nc.call",
    params: { source: "minecraft:stone" },
    effective: true,
    children: [child],
  }
  const failure: TraceViewNode = {
    ...base,
    key: "nc.drop",
    params: { reason: "outside_simulation" },
    effective: false,
    failure: true,
    children: [],
  }
  const direction: TraceViewNode = {
    ...base,
    key: "update.direction",
    params: { direction: "up" },
    effective: false,
    containsFailure: true,
    children: [failure],
  }
  const scope: TraceViewNode = {
    ...parent,
    effective: false,
    containsFailure: true,
    children: [direction],
  }
  const unfiltered = [frame(0, [parent, scope])]
  const filter = {
    ...ALL_KINDS,
    detail: "full",
    showIneffective: false,
    kinds: { ...ALL_KINDS.kinds, nc: false },
  } as const
  const expected = formatTraceText([frame(0, [child, failure])], {
    lang: "en",
    mode: "full",
    effectiveOnly: true,
  })
  expect(textOf(buildLogLines(unfiltered, [], filter, "en"))).toBe(expected)
  expect(copyAsText(unfiltered, filter, "en")).toBe(expected)
})

test("keeps PP directions when only NC is unchecked", () => {
  const base = { block: null, label: null, eventIds: [], children: [] }
  const group: TraceViewNode = {
    ...base,
    key: "pp.group",
    params: { pos },
    effective: true,
    closing: true,
    children: [{ ...base, key: "update.direction", params: { direction: "up" }, effective: true }],
  }
  const groupView = [frame(0, [group])]
  const filter = { ...ALL_KINDS, detail: "full", kinds: { ...ALL_KINDS.kinds, nc: false } } as const
  expect(textOf(buildLogLines(groupView, [], filter, "en"))).toBe(
    formatTraceText(groupView, { lang: "en", mode: "full" }),
  )
})

test("places tick and node lines on steps, a queued call where its update runs; skips closing lines", () => {
  const reordered = steps.toReversed().filter((step) => step.tick !== 0 || step.seq !== 1)
  const compact = buildLogLines(view, reordered, ALL_KINDS, "en")
  expect(compact.map(({ line, step }) => [line.kind, step])).toEqual([
    ["tick", 1],
    ["node", 2],
    ["node", 2],
    ["tick", null],
    ["node", 0],
  ])

  const full = buildLogLines(view, steps, { ...ALL_KINDS, detail: "full" }, "en")
  expect(full.map(({ line, step }) => [line.kind, step])).toEqual([
    ["tick", null],
    ["node", 0],
    ["node", 2],
    ["node", 2],
    ["closing", null],
    ["closing", null],
    ["tick", null],
    ["node", 4],
  ])
  expect([-1, 0, 1, 2, 3, 4, 5].map((position) => currentLineIndex(full, position))).toEqual([
    -1, 1, 1, 3, 3, 7, 7,
  ])
})

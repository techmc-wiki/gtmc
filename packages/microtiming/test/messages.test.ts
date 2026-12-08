import { describe, expect, it } from "vite-plus/test"

import {
  buildTrace,
  buildTraceView,
  formatTraceText,
  placeholders,
  translate,
  TRACE_MESSAGES,
  TRACE_PARAM_KEYS,
  TRACE_RENDERER_PARAMS,
  TRACE_VIEW_KEYS,
  type Core,
  type Pos,
  type TraceEvent,
  type TraceMessage,
} from "../src/wire"

const FIELDS: readonly (keyof TraceMessage)[] = [
  "text",
  "compact",
  "tree",
  "compactTree",
  "coreText",
  "coreCompact",
  "directionText",
  "halfText",
  "directText",
  "replacedText",
  "empty",
  "unchanged",
  "noPos",
  "closing",
  "closingTree",
  "closingProgress",
  "closingProgressTree",
  "failedClosing",
  "failedClosingTree",
  "failedCompact",
  "failedCompactTree",
]

function templateNames(message: TraceMessage): string[] {
  const names: string[] = []
  for (const field of FIELDS) {
    const template = message[field]
    if (typeof template === "string") names.push(...placeholders(template))
  }
  return names
}

describe("trace message catalog", () => {
  it("has a Chinese and English template for every node key", () => {
    for (const key of TRACE_VIEW_KEYS) {
      expect(TRACE_MESSAGES.zh[key]?.text, key).toBeTruthy()
      expect(TRACE_MESSAGES.en[key]?.text, key).toBeTruthy()
    }
  })

  it("defines the same template fields in both languages", () => {
    for (const key of TRACE_VIEW_KEYS) {
      const zh = FIELDS.filter((field) => typeof TRACE_MESSAGES.zh[key][field] === "string")
      const en = FIELDS.filter((field) => typeof TRACE_MESSAGES.en[key][field] === "string")
      expect(en, key).toEqual(zh)
    }
  })

  it("references only declared parameters", () => {
    for (const key of TRACE_VIEW_KEYS) {
      const allowed = new Set([...TRACE_PARAM_KEYS[key], ...TRACE_RENDERER_PARAMS[key]])
      for (const lang of ["zh", "en"] as const) {
        for (const name of templateNames(TRACE_MESSAGES[lang][key])) {
          expect(allowed.has(name), `${lang}.${key}: ${name}`).toBe(true)
        }
      }
    }
  })

  it("uses every parameter that is not renderer-owned", () => {
    for (const key of TRACE_VIEW_KEYS) {
      const used = new Set(templateNames(TRACE_MESSAGES.zh[key]))
      for (const name of TRACE_PARAM_KEYS[key]) {
        if (TRACE_RENDERER_PARAMS[key].includes(name)) continue
        expect(used.has(name), `${key}: ${name}`).toBe(true)
      }
    }
  })
})

describe("trace text languages", () => {
  const pos: Pos = [2, 3, 4]
  const events: TraceEvent[] = [
    {
      tick: 0,
      seq: 0,
      phase: "between_ticks",
      parent: null,
      updateEntryId: null,
      fromEventId: null,
      sourcePos: null,
      targetPos: pos,
      kind: "tileTick.enqueue",
      item: { pos, block: "minecraft:comparator", triggerTick: 1, priority: 0, subTickOrder: 0 },
      delay: 1,
    },
  ]
  const core: Core = { entryFrame: { delta: [], writes: [], effects: [] }, frames: [] }
  const view = buildTraceView(buildTrace(core, { entryFrame: events, frames: [] }))

  it("renders the same node in both languages", () => {
    expect(formatTraceText(view)).toContain("添加计划刻事件（到期刻 1，+1）")
    expect(formatTraceText(view, { lang: "en" })).toContain("scheduled tick added (due tick 1, +1)")
  })

  it("translates a single node for consumers with their own layout", () => {
    expect(
      translate({ key: "tileTick.enqueue", params: { dueTick: 3, delay: 2, priority: 0 } }, "zh"),
    ).toBe("添加计划刻事件（到期刻 3，延迟 2，优先级 0）")
    expect(
      translate({ key: "tileTick.enqueue", params: { dueTick: 3, delay: 2, priority: 0 } }, "en"),
    ).toBe("scheduled tick added (due tick 3, delay 2, priority 0)")
  })
})

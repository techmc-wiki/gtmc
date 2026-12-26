import { expect, it } from "vite-plus/test"

import { playgroundAdvice } from "@/lib/microtiming/playground-advice"

it.each([
  ["blueprint file too large", { completed: 4_194_305, limit: 4_194_304 }, "tooLarge"],
  ["decompressed NBT too large", { limit: 33_554_432 }, "nbtLimit"],
  ["interaction file too large", { completed: 131_073, limit: 131_072 }, "sidecarLimit"],
  ["too many regions", { completed: 17, limit: 16 }, "regionLimit"],
  [
    "region too large",
    { nbtPath: ".Regions.Clock", completed: 262_145, limit: 262_144 },
    "regionLimit",
  ],
  ["regions too large in total", { completed: 1_048_577, limit: 1_048_576 }, "regionLimit"],
  [
    "simulation domain too large",
    { pointer: "/bounds", completed: 1_048_577, limit: 1_048_576 },
    "domainLimit",
  ],
  ["unknown import limit", {}, "importLimit"],
] as const)("selects import advice for %s", (message, details, expected) => {
  expect(playgroundAdvice({ code: "E_IMPORT_INPUT_LIMIT", message, details })).toBe(expected)
})

it.each([
  ["E_GRAPH_NODE_LIMIT", "too many nodes", { completed: 64, limit: 64 }, "limit"],
  ["E_GRAPH_EDGE_LIMIT", "too many edges", { completed: 128, limit: 128 }, "limit"],
  ["E_EDGE_TICK_LIMIT", "edge runs too long", { completed: 1200, limit: 1200 }, "limit"],
  [
    "E_GRAPH_TICK_LIMIT",
    "graph simulates too many ticks",
    { completed: 8192, limit: 8192 },
    "limit",
  ],
  [
    "E_TICK_WORK_LIMIT",
    "too much work in one frame",
    { tick: 3, phase: "block", completed: 32_768, limit: 32_768 },
    "workLimit",
  ],
  [
    "E_VANILLA_UPDATE_LIMIT",
    "vanilla PP depth limit suppressed updates",
    { pos: [0, 1, 0], tick: 3 },
    "updateLimit",
  ],
  [
    "E_GRAPH_BYTE_LIMIT",
    "published objects too large",
    { completed: 33_554_433, limit: 33_554_432 },
    "byteLimit",
  ],
] as const)("selects build advice for %s", (code, message, details, expected) => {
  expect(playgroundAdvice({ code, message, details })).toBe(expected)
})

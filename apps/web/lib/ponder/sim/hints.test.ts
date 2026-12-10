import type { Step, TraceViewFrame, TraceViewNode } from "@gtmc/microtiming/wire"
import { expect, test } from "vite-plus/test"

import { buildHints, hintVisible } from "./hints"
import { DEFAULT_LOG_FILTER } from "./log"

const NC = { ...DEFAULT_LOG_FILTER, kinds: { ...DEFAULT_LOG_FILTER.kinds, nc: true } }
const block = { pos: [0, 0, 3] as [number, number, number], type: "minecraft:observer" }

function stepsOf(count: number): Step[] {
  return Array.from({ length: count }, (_, index) => ({
    tick: 0,
    seq: index,
    kind: "world.write" as const,
    phase: "blockTicks.run" as const,
    block: null,
    effective: true,
    pos: [0, 0, 3] as [number, number, number],
    parent: null,
    writes: 0,
  }))
}

function viewOf(node: TraceViewNode): TraceViewFrame[] {
  return [{ tick: 0, player: false, roots: [node] }]
}

const direction = (seq: number, changed: string): TraceViewNode => ({
  key: "update.direction",
  params: { direction: "north", changed },
  block,
  label: null,
  effective: true,
  eventIds: [[0, seq]],
  children: [],
})

test("hints the blocks an update reaches, not the update itself", () => {
  const node: TraceViewNode = {
    key: "nc.call",
    params: { pos: [0, 0, 3], source: "minecraft:observer", core: true },
    block,
    label: null,
    effective: true,
    eventIds: [[0, 0]],
    children: [direction(1, "powered")],
  }
  const hints = buildHints(viewOf(node), stepsOf(3)).filter((hint) => hintVisible(hint, NC))
  expect(hints.map(({ kind, pos, start }) => [kind, pos.join(), start])).toEqual([
    ["ncTarget", "0,0,3", 1],
  ])
})

test("hints a single-block NC as the target", () => {
  const node: TraceViewNode = {
    key: "nc.call",
    params: { pos: [0, 0, 3], source: "minecraft:redstone_wire" },
    block,
    label: null,
    effective: true,
    eventIds: [[0, 2]],
    children: [],
  }
  const hints = buildHints(viewOf(node), stepsOf(3)).filter((hint) => hintVisible(hint, NC))
  expect(hints.map(({ kind, start }) => [kind, start])).toEqual([["ncTarget", 2]])
})

import type { Pos, Step, TraceViewFrame, TraceViewNode } from "@gtmc/microtiming/wire"

import { eventKey, type LogFilter, type LogKind } from "./log"

export type HintKind =
  | "tileTickAdd"
  | "tileTickRun"
  | "blockEventAdd"
  | "blockEventRun"
  | "nc"
  | "pp"
  | "write"

/** Hints that stay up through their update stack instead of popping. */
export const STACK_HINTS: ReadonlySet<HintKind> = new Set(["nc", "pp"])

const GROUP: Record<HintKind, LogKind> = {
  tileTickAdd: "tick",
  tileTickRun: "tick",
  blockEventAdd: "blockEvent",
  blockEventRun: "blockEvent",
  nc: "nc",
  pp: "pp",
  write: "write",
}

/** One in-viewer hint over a block; `start` and `end` are step indices. */
export interface Hint {
  readonly kind: HintKind
  readonly pos: Pos
  /** Text after the kind label: a delay or the changed properties. */
  readonly detail: string | null
  readonly effective: boolean
  /** Step at which the hint appears. */
  readonly start: number
  /** Last step under the hint's node; for NC and PP this ends the update stack. */
  readonly end: number
}

type HintHead = Pick<Hint, "kind" | "pos" | "detail">

function headOf(node: TraceViewNode): HintHead | null {
  const at = (kind: HintKind, detail: string | null): HintHead | null =>
    node.block ? { kind, pos: node.block.pos, detail } : null
  switch (node.key) {
    case "tileTick.enqueue":
      return at("tileTickAdd", `${node.params.delay} gt`)
    case "tileTick.execute.begin":
      return at("tileTickRun", null)
    case "blockEvent.enqueue":
      return at("blockEventAdd", null)
    case "blockEvent.execute.begin":
      return at("blockEventRun", null)
    case "nc.call":
      return node.params.pos ? { kind: "nc", pos: node.params.pos, detail: null } : null
    case "pp.group":
      return { kind: "pp", pos: node.params.pos, detail: null }
    case "world.write":
      return at("write", node.params.changed || null)
    default:
      return null
  }
}

/** Every hint of a run, ordered by the step it appears at. */
export function buildHints(view: readonly TraceViewFrame[], steps: readonly Step[]): Hint[] {
  const indices = new Map<string, number>()
  for (const [index, step] of steps.entries()) {
    const key = eventKey([step.tick, step.seq])
    if (!indices.has(key)) indices.set(key, index)
  }

  const hints: Hint[] = []
  // Returns the last step under `node`, or -1 when none of its events is a step.
  const visit = (node: TraceViewNode): number => {
    let start = Infinity
    let end = -1
    for (const id of node.eventIds) {
      const index = indices.get(eventKey(id))
      if (index === undefined) continue
      start = Math.min(start, index)
      end = Math.max(end, index)
    }
    for (const child of node.children) end = Math.max(end, visit(child))
    const head = headOf(node)
    if (head && start !== Infinity) hints.push({ ...head, effective: node.effective, start, end })
    return end
  }
  for (const frame of view) {
    for (const root of frame.roots) visit(root)
  }
  return hints.toSorted((a, b) => a.start - b.start)
}

/** The log's kind switches and effectiveness switch apply to hints too. */
export function hintVisible(hint: Hint, filter: LogFilter): boolean {
  return filter.kinds[GROUP[hint.kind]] && (filter.showIneffective || hint.effective)
}

import type { Pos, Step, TraceViewFrame, TraceViewNode } from "@gtmc/microtiming/wire"

import { stepLookup, type LogFilter, type LogKind } from "./log"

export type HintKind =
  | "tileTickAdd"
  | "tileTickRun"
  | "blockEventAdd"
  | "blockEventRun"
  | "ncTarget"
  | "ppTarget"
  | "write"

export type HintLabels = Record<HintKind, string>

const GROUP: Record<HintKind, LogKind> = {
  tileTickAdd: "tick",
  tileTickRun: "tick",
  blockEventAdd: "blockEvent",
  blockEventRun: "blockEvent",
  ncTarget: "nc",
  ppTarget: "pp",
  write: "write",
}

/** One in-viewer hint over a block, appearing at step `start`. */
export interface Hint {
  readonly kind: HintKind
  readonly pos: Pos
  /** Text after the kind label: a delay or the changed properties. */
  readonly detail: string | null
  readonly effective: boolean
  readonly start: number
}

type HintHead = Pick<Hint, "kind" | "pos" | "detail">
type TargetKind = "ncTarget" | "ppTarget"

/** `target` is the kind of the update directions `node` may hold, null outside an update. */
function headOf(node: TraceViewNode, target: TargetKind | null): HintHead | null {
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
    case "nc.call": {
      const { pos, core } = node.params
      return !core && pos ? { kind: "ncTarget", pos, detail: null } : null
    }
    case "update.direction":
      return target && !node.params.outside ? at(target, node.params.changed ?? null) : null
    case "world.write":
      return at("write", node.params.changed || null)
    default:
      return null
  }
}

/** The direction kind a node's children carry, kept through a compact run. */
function targetsOf(node: TraceViewNode, inherited: TargetKind | null): TargetKind | null {
  switch (node.key) {
    case "nc.call":
      return node.params.core ? "ncTarget" : null
    case "pp.group":
      return "ppTarget"
    case "update.run":
      return inherited
    default:
      return null
  }
}

/** Every hint of a run, ordered by the step it appears at. */
export function buildHints(view: readonly TraceViewFrame[], steps: readonly Step[]): Hint[] {
  const lookup = stepLookup(steps)
  const hints: Hint[] = []
  const visit = (node: TraceViewNode, target: TargetKind | null): void => {
    const head = headOf(node, target)
    const start = lookup.placeOf(node)
    if (head && start !== null) hints.push({ ...head, effective: node.effective, start })
    const inner = targetsOf(node, target)
    for (const child of node.children) visit(child, inner)
  }
  for (const frame of view) {
    for (const root of frame.roots) visit(root, null)
  }
  return hints.toSorted((a, b) => a.start - b.start)
}

/** The log's kind switches and effectiveness switch apply to hints too. */
export function hintVisible(hint: Hint, filter: LogFilter): boolean {
  return filter.kinds[GROUP[hint.kind]] && (filter.showIneffective || hint.effective)
}

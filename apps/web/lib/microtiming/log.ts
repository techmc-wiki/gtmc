import {
  formatTraceLines,
  formatTraceText,
  type EventId,
  type Step,
  type TraceLine,
  type TraceViewFrame,
  type TraceViewNode,
} from "@gtmc/microtiming/wire"

/** Kind groups the reader can switch on and off. */
export type LogKind = "tick" | "blockEvent" | "nc" | "pp" | "write"

/** One colour per kind, shared by the log and the in-scene event hints. */
export const LOG_KIND_COLORS: Record<LogKind, string> = {
  tick: "#d97706",
  blockEvent: "#9333ea",
  nc: "#0284c7",
  pp: "#16a34a",
  write: "#e11d48",
}

export interface LogFilter {
  detail: "compact" | "full"
  kinds: Record<LogKind, boolean>
  /** When false, the projection drops ineffective lines (CLI --trace-effective-only). */
  showIneffective: boolean
}

/** Scheduled ticks, block events and block writes; NC and PP updates and ineffective lines start hidden. */
export const DEFAULT_LOG_FILTER: LogFilter = {
  detail: "compact",
  kinds: { tick: true, blockEvent: true, nc: false, pp: false, write: true },
  showIneffective: false,
}

/** Stable wire identity of one event: `${tick}:${seq}`. */
export function eventKey(id: EventId): string {
  return `${id[0]}:${id[1]}`
}

/**
 * Rows that only queue an update: an NC or PP call puts an entry in the
 * updater, which runs it after the entries queued before it.
 */
const QUEUE_KINDS: ReadonlySet<Step["kind"]> = new Set(["nc.call", "pp.call", "update.enqueue"])

/** Places a run's trace nodes on its steps. */
export function stepLookup(steps: readonly Step[]) {
  const indices = new Map<string, { index: number; queues: boolean }>()
  for (const [index, step] of steps.entries()) {
    const key = eventKey([step.tick, step.seq])
    if (!indices.has(key)) indices.set(key, { index, queues: QUEUE_KINDS.has(step.kind) })
  }
  const placed = new Map<TraceViewNode, number | null>()
  const placeOf = (node: TraceViewNode): number | null => {
    const known = placed.get(node)
    if (known !== undefined) return known
    let place: number | null = null
    for (const id of node.eventIds) {
      const found = indices.get(eventKey(id))
      if (found && !found.queues) place = Math.min(place ?? found.index, found.index)
    }
    for (const child of node.children) {
      const at = placeOf(child)
      if (at !== null) place = Math.min(place ?? at, at)
    }
    placed.set(node, place)
    return place
  }
  return {
    indexOf: (id: EventId): number | undefined => indices.get(eventKey(id))?.index,
    /** Earliest step among `ids`, queue rows included; null when none is a step. */
    firstOf(ids: readonly EventId[]): number | null {
      let first: number | null = null
      for (const id of ids) {
        const index = indices.get(eventKey(id))?.index
        if (index !== undefined) first = Math.min(first ?? index, index)
      }
      return first
    },
    /**
     * The step a node happens at: its earliest row other than queue rows,
     * descendants included, so a queued update shows where it runs. Null when
     * the node's subtree has only queue rows.
     */
    placeOf,
  }
}

export interface LogLine {
  readonly line: TraceLine
  /** The step this line happens at (`stepLookup`); null for closing lines or no matching step. */
  readonly step: number | null
}

const KIND_GROUP_BY_PREFIX: ReadonlyArray<readonly [string, LogKind]> = [
  ["tileTick.", "tick"],
  ["blockEvent.", "blockEvent"],
  ["nc.", "nc"],
  ["update.", "nc"],
  ["pp.", "pp"],
  ["world.", "write"],
  ["ticker.", "write"],
  ["torch.", "write"],
]

/** The kind group of a trace node key; null for keys no filter controls (actions, randomness, entities). */
export function kindOf(key: string): LogKind | null {
  for (const [prefix, group] of KIND_GROUP_BY_PREFIX) {
    if (key.startsWith(prefix)) return group
  }
  // The schema leaves `dispense` unprefixed; both spellings appear in the wire data.
  if (key === "dispense" || key === "dispenser") return "write"
  return null
}

/**
 * Drops nodes of unchecked kinds and hoists their children in place. Failure rows
 * always stay, but the scopes around them follow the filter. `update.*` rows are
 * directions of the NC or PP update that owns them, so they take their parent's kind.
 */
function pruneNodes(
  nodes: TraceViewNode[],
  kinds: LogFilter["kinds"],
  parentKind: LogKind | null,
): TraceViewNode[] {
  let result: TraceViewNode[] | undefined
  for (const [index, node] of nodes.entries()) {
    const kind = (node.key.startsWith("update.") && parentKind) || kindOf(node.key)
    const children = pruneNodes(node.children, kinds, kind)
    if (kind !== null && !kinds[kind] && !node.failure) {
      result ??= nodes.slice(0, index)
      for (const child of children) result.push(child)
    } else if (children !== node.children) {
      result ??= nodes.slice(0, index)
      result.push({ ...node, children })
    } else {
      result?.push(node)
    }
  }
  return result ?? nodes
}

function pruneKinds(view: readonly TraceViewFrame[], kinds: LogFilter["kinds"]) {
  if (Object.values(kinds).every(Boolean)) return view
  return view.map((frame) => {
    const roots = pruneNodes(frame.roots, kinds, null)
    return roots === frame.roots ? frame : { ...frame, roots }
  })
}

/** The panel's lines: `formatTraceLines` over the view with unchecked kinds pruned. */
export function buildLogLines(
  view: readonly TraceViewFrame[],
  steps: readonly Step[],
  filter: LogFilter,
  lang: "zh" | "en",
): LogLine[] {
  const lookup = stepLookup(steps)
  const lines = formatTraceLines(pruneKinds(view, filter.kinds), {
    lang,
    style: "tree",
    mode: filter.detail,
    effectiveOnly: !filter.showIneffective,
  })
  const parentOf = new Map<TraceViewNode, TraceViewNode>()
  for (const line of lines) {
    if (line.kind === "node") for (const child of line.node.children) parentOf.set(child, line.node)
  }
  // A queue row with nothing run under it (a full-mode NC registration) shows with its parent.
  const stepOf = (node: TraceViewNode): number | null => {
    const parent = parentOf.get(node)
    return lookup.placeOf(node) ?? (parent ? stepOf(parent) : lookup.firstOf(node.eventIds))
  }
  return lines.map((line) => ({
    line,
    step:
      line.kind === "closing"
        ? null
        : line.kind === "tick"
          ? lookup.firstOf(line.eventIds)
          : stepOf(line.node),
  }))
}

/** Indices of the steps the panel shows a line for; event playback dwells only on these. */
export function visibleStepIndices(
  view: readonly TraceViewFrame[],
  steps: readonly Step[],
  filter: LogFilter,
  lang: "zh" | "en",
): Set<number> {
  const visible = new Set<number>()
  for (const { step } of buildLogLines(view, steps, filter, lang)) {
    if (step !== null) visible.add(step)
  }
  return visible
}

/** Index of the last line whose step is at or before `position`; -1 when none. */
export function currentLineIndex(lines: readonly LogLine[], position: number): number {
  return lines.findLastIndex(({ step }) => step !== null && step <= position)
}

/** Exactly the text the panel shows, for the copy button. */
export function copyAsText(
  view: readonly TraceViewFrame[],
  filter: LogFilter,
  lang: "zh" | "en",
): string {
  return formatTraceText(pruneKinds(view, filter.kinds), {
    lang,
    style: "tree",
    mode: filter.detail,
    effectiveOnly: !filter.showIneffective,
  })
}

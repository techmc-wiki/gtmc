import {
  formatTraceText,
  type EventId,
  type Step,
  type TraceViewFrame,
  type TraceViewNode,
} from "@gtmc/microtiming/wire"

/** Kind groups the reader can switch on and off. */
export type LogKind = "tick" | "blockEvent" | "nc" | "pp" | "write"

export interface LogFilter {
  detail: "compact" | "full"
  kinds: Record<LogKind, boolean>
  /**
   * When false, nodes marked `effective: false` are hidden and their visible
   * children are promoted. When true, ineffective rows stay in the log.
   */
  effective: boolean
}

export const DEFAULT_LOG_FILTER: LogFilter = {
  detail: "compact",
  kinds: { tick: true, blockEvent: true, nc: true, pp: true, write: true },
  effective: false,
}

/** Stable wire identity of one event: `${tick}:${seq}`. */
export function eventKey(id: EventId): string {
  return `${id[0]}:${id[1]}`
}

export interface LogRow {
  /** `${eventKey(firstEvent)}` plus a per-row suffix when needed. */
  id: string
  depth: number
  node: TraceViewNode
  parentId: string | null
  /** For a node whose first event's parent lives in an earlier tick: the far parent's row id. */
  continuationOf?: string
  /** For the original node: the id of the continuation row it was repeated at. */
  continuedAt?: string
  /**
   * True for the single placeholder row that stands in for the prunable detail
   * of one parent in compact mode. Placeholder rows own no visible step.
   */
  summary?: true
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

function kindOf(key: string): LogKind | null {
  for (const [prefix, group] of KIND_GROUP_BY_PREFIX) {
    if (key.startsWith(prefix)) return group
  }
  // The schema leaves `dispense` unprefixed; both spellings appear in the wire data.
  if (key === "dispense" || key === "dispenser") return "write"
  return null
}

function isHiddenByFilter(node: TraceViewNode, filter: LogFilter): boolean {
  if (node.failure === true || node.containsFailure === true) return false
  const group = kindOf(node.key)
  if (group !== null && !filter.kinds[group]) return true
  return !filter.effective && !node.effective
}

interface Ordinals {
  readonly step: ReadonlyMap<string, number>
  readonly fallback: ReadonlyMap<string, number>
}

function collectEventIds(nodes: readonly TraceViewNode[], into: Map<string, EventId>): void {
  for (const node of nodes) {
    for (const id of node.eventIds) {
      const key = eventKey(id)
      if (!into.has(key)) into.set(key, id)
    }
    collectEventIds(node.children, into)
  }
}

function ordinalsOf(view: readonly TraceViewFrame[], steps: readonly Step[]): Ordinals {
  const step = new Map<string, number>()
  for (let index = 0; index < steps.length; index++) {
    const item = steps[index]!
    const key = eventKey([item.tick, item.seq])
    if (!step.has(key)) step.set(key, index)
  }

  const ids = new Map<string, EventId>()
  for (const frame of view) collectEventIds(frame.roots, ids)
  const sorted = [...ids.values()].toSorted((left, right) =>
    left[0] === right[0] ? left[1] - right[1] : left[0] - right[0],
  )
  const fallback = new Map<string, number>()
  for (let index = 0; index < sorted.length; index++) {
    fallback.set(eventKey(sorted[index]!), index)
  }

  return { step, fallback }
}

interface WalkState {
  readonly filter: LogFilter
  readonly position: number
  readonly ordinals: Ordinals
  readonly stepByKey: ReadonlyMap<string, Step>
  readonly rows: LogRow[]
  readonly rowByEvent: Map<string, LogRow>
  readonly usedIds: Set<string>
}

function uniqueId(state: WalkState, base: string): string {
  let id = base
  let suffix = 2
  while (state.usedIds.has(id)) {
    id = `${base}.${suffix}`
    suffix += 1
  }
  state.usedIds.add(id)
  return id
}

function emitNode(
  node: TraceViewNode,
  depth: number,
  parentId: string | null,
  state: WalkState,
): void {
  const first = node.eventIds[0]
  const row: LogRow = {
    id: uniqueId(state, first === undefined ? node.key : eventKey(first)),
    depth,
    node,
    parentId,
  }
  state.rows.push(row)
  if (first !== undefined) state.rowByEvent.set(eventKey(first), row)

  walk(node.children, depth + 1, row.id, state)
}

/**
 * Adds the cross-tick continuation rows once every tree row exists, so a far
 * parent is only repeated when it stayed visible after filtering.
 */
function pairFarParents(state: WalkState): void {
  const rows = [...state.rows]
  const visible = new Set(rows.map((row) => row.id))
  for (const row of rows) {
    if (row.summary === true) continue
    const first = row.node.eventIds[0]
    if (first === undefined) continue
    const parent = state.stepByKey.get(eventKey(first))?.parent ?? null
    if (parent === null || parent[0] >= first[0]) continue
    const parentRow = state.rowByEvent.get(eventKey(parent))
    if (!parentRow || parentRow === row || !visible.has(parentRow.id)) continue

    const continuation: LogRow = {
      id: uniqueId(state, `${eventKey(first)}.cont`),
      depth: row.depth + 1,
      node: row.node,
      parentId: row.parentId,
      continuationOf: parentRow.id,
    }
    row.continuedAt = continuation.id
    state.rows.splice(state.rows.indexOf(row), 0, continuation)
  }
}

function walk(
  nodes: readonly TraceViewNode[],
  depth: number,
  parentId: string | null,
  state: WalkState,
): void {
  const compact = state.filter.detail === "compact"
  let fold: LogRow | null = null

  for (const node of nodes) {
    if (
      compact &&
      node.summary === true &&
      node.failure !== true &&
      node.containsFailure !== true
    ) {
      // The compact layout drops the folded summary row and keeps its meaningful children.
      walk(node.children, depth, parentId, state)
      continue
    }

    const first = node.eventIds[0]
    if (first !== undefined) {
      const key = eventKey(first)
      const ordinal = state.ordinals.step.get(key) ?? state.ordinals.fallback.get(key) ?? -1
      if (ordinal > state.position) {
        walk(node.children, depth, parentId, state)
        continue
      }
    }

    if (isHiddenByFilter(node, state.filter)) {
      walk(node.children, depth, parentId, state)
      continue
    }

    if (
      compact &&
      node.prunable === true &&
      node.failure !== true &&
      node.containsFailure !== true
    ) {
      if (fold === null) {
        fold = {
          id: uniqueId(
            state,
            `fold:${parentId ?? "root"}:${first === undefined ? node.key : eventKey(first)}`,
          ),
          depth,
          node,
          parentId,
          summary: true,
        }
        state.rows.push(fold)
      }
      walk(node.children, depth, fold.id, state)
      continue
    }

    emitNode(node, depth, parentId, state)
  }
}

/**
 * Flattens the typed view into display rows.
 *
 * `position` is a global step index: in event mode it is the current step
 * index, and in tick mode the caller passes the last step whose tick is at or
 * before the displayed tick. When `steps` is omitted the index is inferred
 * from the view's own event ids, which is only exact when the view is full.
 */
export function buildLogRows(
  view: readonly TraceViewFrame[],
  position: number,
  filter: LogFilter,
  steps: readonly Step[] = [],
): LogRow[] {
  const state: WalkState = {
    filter,
    position,
    ordinals: ordinalsOf(view, steps),
    stepByKey: new Map(steps.map((step) => [eventKey([step.tick, step.seq]), step])),
    rows: [],
    rowByEvent: new Map(),
    usedIds: new Set(),
  }
  for (const frame of view) walk(frame.roots, 0, null, state)
  pairFarParents(state)
  return state.rows
}

/** Every event that belongs to a row actually shown; placeholder rows own none. */
export function visibleEventIds(rows: readonly LogRow[]): Set<string> {
  const visible = new Set<string>()
  for (const row of rows) {
    if (row.summary === true) continue
    for (const id of row.node.eventIds) visible.add(eventKey(id))
  }
  return visible
}

/** Whether an event-stepping step should be offered given the visible rows. */
export function stepVisible(step: Step, visible: ReadonlySet<string>): boolean {
  return visible.has(eventKey([step.tick, step.seq]))
}

/** Renders the whole run as the shared tree or indent text. */
export function copyAsText(
  view: readonly TraceViewFrame[],
  lang: "zh" | "en",
  style: "tree" | "indent",
): string {
  return formatTraceText(view, { lang, style, mode: "full" })
}

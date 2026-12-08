import {
  registryId,
  type TraceBlock,
  type TraceCoordinates,
  type TraceFrame,
  type TraceRow,
} from "./trace"
import type {
  BlockEventFailure,
  Dir,
  DoorHalf,
  EventId,
  ItemStack,
  Pos,
  Priority,
  Progress,
  Reject,
  Skip,
  State,
  Step,
  UpdateEntryKind,
} from "./types"

export type TraceViewOptions = TraceCoordinates & { baseTick?: number }
export type EventOrigin = EventId | "checkpoint"

type Origin = { origin?: EventOrigin }

/** Parameters behind one node key; every value the reader interpolates. */
export type TraceParamsMap = {
  "action.begin": Origin & { actionId: string; half?: DoorHalf }
  "tileTick.query": Origin & { query: "isQueued" | "isTicking"; result: boolean }
  "tileTick.enqueue": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.duplicate": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.reject": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.dequeue": Origin
  "tileTick.limit": Origin & { completed: number; limit: number }
  "update.enqueue": Origin & { entryKind: UpdateEntryKind }
  "tileTick.execute.begin": Origin & { endProgress?: Progress }
  "tileTick.skip": Origin & { reason: Skip }
  "blockEvent.enqueue": Origin & { eventType: number; data: number }
  "blockEvent.duplicate": Origin & { eventType: number; data: number }
  "blockEvent.dequeue": Origin & { eventType: number; data: number }
  "blockEvent.reject": Origin & { eventType: number; data: number; reason: Reject }
  "blockEvent.skip": Origin & { eventType: number; data: number; reason: Skip }
  "blockEvent.execute.begin": Origin & {
    eventType: number
    data: number
    handled?: boolean
    reason?: BlockEventFailure
  }
  "nc.call": Origin & {
    pos?: Pos
    source: string
    core?: true
    from?: EventOrigin
  }
  "nc.dispatch": Origin & { directionFromCore?: Dir }
  "nc.respond.begin": Origin
  "nc.drop": Origin & { reason: Reject }
  "pp.call": Origin & {
    mode: "queued" | "direct"
    neighborPos: Pos
    neighborState: State
    changed?: string
    from?: EventOrigin
  }
  "pp.respond.begin": Origin & { callbackDirection: Dir; returned?: State }
  "pp.drop": Origin & { reason: Reject }
  "world.write": Origin & {
    before: State
    after: State
    changed: string
    player?: true
  }
  "world.comparatorOutput": Origin & { before: number; after: number }
  "world.inventory": Origin & {
    slot: number
    before: ItemStack | null
    after: ItemStack | null
  }
  dispense: Origin & { slot: number }
  "ticker.register": Origin & { list: "active" | "pending"; replaced: boolean }
  "ticker.remove": Origin & { reason: "replaced" | "finish" | "landed" }
  "ticker.skip": Origin & { reason: "invalid_state" }
  "ticker.execute.begin": Origin & { progress: Progress; endProgress?: Progress }
  "torch.burnout": Origin
  noteParticle: Origin & { note: number }
  "pp.group": { pos: Pos }
  "update.direction": { direction: Dir; changed?: string; outside?: true }
  "update.run": { directions: Dir[] }
}

export type TraceViewKey = keyof TraceParamsMap
export type TraceViewParams = TraceParamsMap[TraceViewKey]

type NodeBase = {
  kind: TraceRow["event"]["kind"] | "pp.group" | "update.direction" | "update.run"
  block: TraceBlock | null
  label: string | null
  /** English form of a localized label; neutral labels leave it unset. */
  labelEn?: string | null
  indexedLabel?: string
  effective: boolean
  eventIds: EventId[]
  children: TraceViewNode[]
  /** Alternate grouping for the indent layout: the first child owns the rest. */
  indent?: true
  direction?: Dir
  directions?: Dir[]
  /** Rendered only by the compact (summary) layout. */
  summary?: true
  /** Hidden by the compact layout, with its children shown in its place. */
  prunable?: true
  reason?: BlockEventFailure
  /** A completion row exists for this node. */
  closing?: true
  /** Explicit diagnostics that survive compact pruning, without becoming world changes. */
  failure?: true
  /** Propagates failure visibility through otherwise inert enclosing scopes. */
  containsFailure?: true
}

export type TraceViewNode = {
  [K in TraceViewKey]: { key: K; params: TraceParamsMap[K] } & NodeBase
}[TraceViewKey]

export type TraceViewFrame = {
  tick: number
  action?: {
    id: string
    block: TraceBlock | null
    label: string | null
    labelEn?: string | null
    indexedLabel?: string
    eventIds: EventId[]
  }
  player: boolean
  roots: TraceViewNode[]
}

const KEY_TABLE: Record<TraceViewKey, true> = {
  "action.begin": true,
  "tileTick.query": true,
  "tileTick.enqueue": true,
  "tileTick.duplicate": true,
  "tileTick.reject": true,
  "tileTick.dequeue": true,
  "tileTick.limit": true,
  "update.enqueue": true,
  "tileTick.execute.begin": true,
  "tileTick.skip": true,
  "blockEvent.enqueue": true,
  "blockEvent.duplicate": true,
  "blockEvent.dequeue": true,
  "blockEvent.reject": true,
  "blockEvent.skip": true,
  "blockEvent.execute.begin": true,
  "nc.call": true,
  "nc.dispatch": true,
  "nc.respond.begin": true,
  "nc.drop": true,
  "pp.call": true,
  "pp.respond.begin": true,
  "pp.drop": true,
  "world.write": true,
  "world.comparatorOutput": true,
  "world.inventory": true,
  dispense: true,
  "ticker.register": true,
  "ticker.remove": true,
  "ticker.skip": true,
  "ticker.execute.begin": true,
  "torch.burnout": true,
  noteParticle: true,
  "pp.group": true,
  "update.direction": true,
  "update.run": true,
}

export const TRACE_VIEW_KEYS = Object.keys(KEY_TABLE) as readonly TraceViewKey[]

const PRUNABLE: ReadonlySet<string> = new Set<TraceViewKey>([
  "tileTick.query",
  "tileTick.dequeue",
  "tileTick.reject",
  "tileTick.limit",
  "blockEvent.dequeue",
  "blockEvent.reject",
  "ticker.skip",
  "ticker.remove",
  "dispense",
  "nc.drop",
  "pp.drop",
  "nc.respond.begin",
  "pp.respond.begin",
  "nc.dispatch",
  "update.enqueue",
])

const PP_ORDER: readonly Dir[] = ["west", "east", "north", "south", "down", "up"]

function properties(state: State): string[] {
  const start = state?.indexOf("[") ?? -1
  return state !== null && start >= 0 ? state.slice(start + 1, -1).split(",") : []
}

function changes(before: State, after: State): string {
  const old = new Set(properties(before))
  const next = properties(after).filter((prop) => !old.has(prop))
  const fromBlock = registryId(before)
  const toBlock = registryId(after)
  if (fromBlock !== toBlock) next.unshift(`${fromBlock} → ${toBlock}`)
  return next.join(", ")
}

function originOf(e: TraceRow["event"], baseTick: number): EventOrigin | null {
  if (!("fromEventId" in e) || e.fromEventId === null) return null
  if (Array.isArray(e.fromEventId)) return [e.fromEventId[0] + baseTick, e.fromEventId[1]]
  return "checkpoint"
}

function paramsOf(e: TraceRow["event"], baseTick: number, closing?: TraceRow["event"]) {
  const p: Record<string, unknown> = {}
  switch (e.kind) {
    case "action.begin":
      p.actionId = e.actionId
      if (e.half) p.half = e.half
      break
    case "action.end":
      p.actionId = e.actionId
      p.result = e.result
      break
    case "tileTick.query":
      p.query = e.query
      p.result = e.result
      break
    case "tileTick.enqueue":
    case "tileTick.duplicate":
    case "tileTick.reject":
      p.dueTick = e.item.triggerTick + baseTick
      p.delay = e.delay
      p.priority = e.item.priority
      break
    case "tileTick.dequeue":
      break
    case "tileTick.limit":
      p.completed = e.completed
      p.limit = e.limit
      break
    case "tileTick.execute.begin":
      break
    case "tileTick.skip":
      p.reason = e.reason
      break
    case "blockEvent.enqueue":
    case "blockEvent.duplicate":
    case "blockEvent.dequeue":
    case "blockEvent.reject":
    case "blockEvent.skip":
    case "blockEvent.execute.begin":
      p.eventType = e.key.eventType
      p.data = e.key.data
      if (e.kind === "blockEvent.reject" || e.kind === "blockEvent.skip") p.reason = e.reason
      break
    case "update.enqueue":
      p.entryKind = e.entryKind
      break
    case "nc.call": {
      const at = e.updateCore ?? e.targetPos
      if (at) p.pos = at
      p.source = e.sourceBlock
      if (e.updateCore) p.core = true
      break
    }
    case "nc.dispatch":
      if (e.directionFromCore) p.directionFromCore = e.directionFromCore
      break
    case "nc.drop":
      p.reason = e.reason
      break
    case "pp.call":
      p.mode = e.mode
      p.neighborPos = e.neighborPos
      p.neighborState = e.neighborState
      break
    case "pp.respond.begin":
      p.callbackDirection = e.callbackDirection
      break
    case "pp.drop":
      p.reason = e.reason
      break
    case "world.write":
      p.before = e.before.state
      p.after = e.after.state
      p.changed = changes(e.before.state, e.after.state)
      if (e.phase === "between_ticks") p.player = true
      break
    case "world.comparatorOutput":
      p.before = e.before
      p.after = e.after
      break
    case "world.inventory":
      p.slot = e.slot
      p.before = e.before
      p.after = e.after
      break
    case "dispense":
      p.slot = e.slot
      break
    case "ticker.register":
      p.list = e.list
      p.replaced = e.replaced
      break
    case "ticker.remove":
      p.reason = e.reason
      break
    case "ticker.skip":
      p.reason = e.reason
      break
    case "ticker.execute.begin":
      p.progress = e.motion.progress
      break
    case "torch.burnout":
      break
    case "noteParticle":
      p.note = e.note
      break
    default:
      break
  }
  const origin = originOf(e, baseTick)
  if (origin !== null) {
    p.origin = origin
    if (e.kind === "nc.call" || e.kind === "pp.call") p.from = origin
  }
  if (closing) {
    if (closing.kind === "pp.respond.end") p.returned = closing.returned
    if (closing.kind === "blockEvent.execute.end") {
      p.handled = closing.handled
      if (!closing.handled) p.reason = closing.reason
    }
    if (closing.kind === "ticker.execute.end" && closing.motion) {
      p.endProgress = closing.motion.progress
    }
  }
  return p as unknown as TraceViewParams
}

function make(key: TraceViewKey, params: TraceViewParams, base: NodeBase): TraceViewNode {
  return { key, params, ...base } as TraceViewNode
}

function diffPp(response: TraceRow): string {
  const end = response.closing?.event
  if (response.event.kind !== "pp.respond.begin" || end?.kind !== "pp.respond.end") return ""
  return changes(response.event.state, end.returned)
}

function ppGroup(siblings: readonly TraceRow[], start: number): Pos | undefined {
  const first = siblings[start]?.event
  if (first?.kind !== "pp.call" || !first.updateCore || start + PP_ORDER.length > siblings.length) {
    return
  }
  const core = first.updateCore
  for (const [i, dir] of PP_ORDER.entries()) {
    const event = siblings[start + i]!.event
    if (
      event.kind !== "pp.call" ||
      event.mode !== first.mode ||
      event.parent?.[0] !== first.parent?.[0] ||
      event.parent?.[1] !== first.parent?.[1] ||
      !event.updateCore ||
      event.updateCore[0] !== core[0] ||
      event.updateCore[1] !== core[1] ||
      event.updateCore[2] !== core[2] ||
      (event.directionFromCore ?? event.callbackDirection) !== dir
    ) {
      return
    }
  }
  return core
}

function rowIds(row: TraceRow): EventId[] {
  const { tick, seq } = row.event
  const end = row.closing?.event
  return end
    ? [
        [tick, seq],
        [end.tick, end.seq],
      ]
    : [[tick, seq]]
}

const visible = (node: TraceViewNode) => node.effective || node.failure || node.containsFailure

/** Builds the full, flag-annotated view tree. Layouts decide what to hide or fold. */
export function buildTraceView(
  frames: readonly TraceFrame[],
  options: TraceViewOptions = {},
): TraceViewFrame[] {
  const baseTick = options.baseTick ?? 0

  function base(row: TraceRow, children: TraceViewNode[]): TraceViewNode {
    const { event, label, labelEn, indexedLabel, block, closing } = row
    const key = event.kind as TraceViewKey
    const node = make(key, paramsOf(event, baseTick, closing?.event), {
      kind: event.kind,
      block,
      label,
      labelEn,
      indexedLabel,
      effective: row.effective,
      eventIds: rowIds(row),
      children,
    })
    if (PRUNABLE.has(key)) node.prunable = true
    if (closing || !PRUNABLE.has(key)) node.closing = true
    if (
      event.kind === "tileTick.duplicate" ||
      event.kind === "blockEvent.duplicate" ||
      event.kind === "tileTick.skip" ||
      event.kind === "blockEvent.skip"
    ) {
      node.failure = true
    }
    if (
      event.kind === "blockEvent.execute.begin" &&
      closing?.event.kind === "blockEvent.execute.end" &&
      !closing.event.handled
    ) {
      node.failure = true
      node.reason = closing.event.reason
    }
    if (children.some((child) => child.failure || child.containsFailure)) {
      node.containsFailure = true
    }
    return node
  }

  /** Folds a run of invisible directions into one compact summary node. */
  function fold(directions: TraceViewNode[]): TraceViewNode[] {
    const result: TraceViewNode[] = []
    for (const node of directions) {
      if (visible(node)) {
        result.push(node)
        continue
      }
      const last = result.at(-1)
      const run =
        last?.summary && last.key === "update.run"
          ? (last as Extract<TraceViewNode, { key: "update.run" }>)
          : undefined
      if (run) {
        run.directions!.push(node.direction!)
        run.eventIds.push(...node.eventIds)
        run.children.push(node)
      } else {
        const dirs = [node.direction!]
        result.push(
          make(
            "update.run",
            { directions: dirs },
            {
              kind: "update.run",
              block: null,
              label: null,
              effective: false,
              eventIds: [...node.eventIds],
              children: [node],
              directions: dirs,
              summary: true,
            },
          ),
        )
      }
    }
    return result
  }

  function direction(
    row: TraceRow,
    dir: Dir,
    pp: boolean,
    projected: ReadonlyMap<TraceRow, TraceViewNode[]>,
  ): TraceViewNode {
    const entry = pp
      ? row.children.find((child) => child.event.kind === "update.enqueue")
      : undefined
    const response = (entry ?? row).children.find(
      (child) => child.event.kind === (pp ? "pp.respond.begin" : "nc.respond.begin"),
    )
    const endpoint =
      response ?? (entry ?? row).children.find((child) => child.event.kind === "pp.drop") ?? row
    const difference = pp && response ? diffPp(response) : ""
    const details = siblings(row.children, projected)
    const params: TraceParamsMap["update.direction"] = { direction: dir }
    if (difference) params.changed = difference
    if (row.event.kind === "nc.drop" || row.event.kind === "pp.drop") params.outside = true
    const node = make("update.direction", params, {
      kind: "update.direction",
      block: endpoint.block,
      label: endpoint.label,
      labelEn: endpoint.labelEn,
      indexedLabel: endpoint.indexedLabel,
      effective: row.effective,
      eventIds: rowIds(row),
      children: details,
      direction: dir,
    })
    if (entry) {
      node.eventIds.push(...rowIds(entry))
      for (const child of entry.children) node.eventIds.push(...rowIds(child))
    }
    if (details.some((child) => child.failure || child.containsFailure)) node.containsFailure = true
    return node
  }

  function siblings(
    rows: readonly TraceRow[],
    projected: ReadonlyMap<TraceRow, TraceViewNode[]>,
  ): TraceViewNode[] {
    const nodes: TraceViewNode[] = []
    for (let i = 0; i < rows.length; i++) {
      const core = ppGroup(rows, i)
      if (!core) {
        nodes.push(...projected.get(rows[i]!)!)
        continue
      }
      const dirs = PP_ORDER.map((dir, offset) => direction(rows[i + offset]!, dir, true, projected))
      i += PP_ORDER.length - 1
      const children = fold(dirs)
      const group = make(
        "pp.group",
        { pos: core },
        {
          kind: "pp.group",
          block: null,
          label: null,
          effective: dirs.some((d) => d.effective),
          eventIds: dirs.flatMap((d) => d.eventIds),
          children,
          closing: true,
        },
      )
      if (dirs.some((d) => d.failure || d.containsFailure)) group.containsFailure = true
      nodes.push(group)
    }
    return nodes
  }

  const view: TraceViewFrame[] = []
  for (const frame of frames) {
    const projected = new Map<TraceRow, TraceViewNode[]>()
    const hasWrite = new Set<TraceRow>()
    for (let i = frame.rows.length - 1; i >= 0; i--) {
      const row = frame.rows[i]!
      const e = row.event
      if (e.kind.endsWith(".end")) continue
      if (e.kind === "world.write" || row.children.some((child) => hasWrite.has(child))) {
        hasWrite.add(row)
      }
      const children = siblings(row.children, projected)
      const node = base(row, children)
      if (e.kind === "ticker.execute.begin" && !hasWrite.has(row)) node.prunable = true
      if (e.kind === "nc.call" && e.updateCore) {
        const entry = row.children.find(
          (child) =>
            child.event.kind === "update.enqueue" && child.event.entryKind === "SixWayEntry",
        )
        if (entry) {
          const dirs = entry.children.flatMap((child) => {
            const event = child.event
            return (event.kind === "nc.dispatch" ||
              event.kind === "nc.drop" ||
              event.kind === "nc.respond.begin") &&
              event.directionFromCore
              ? [direction(child, event.directionFromCore, false, projected)]
              : []
          })
          const updates = fold(dirs)
          const registration = base(entry, [])
          node.children = [registration, ...updates]
          node.eventIds.push(...rowIds(entry))
          if (updates.length) node.indent = true
          if (dirs.some((d) => d.failure || d.containsFailure)) node.containsFailure = true
        }
      }
      projected.set(row, [node])
    }
    const roots = siblings(frame.roots, projected)
    const action = frame.roots.find((row) => row.event.kind === "action.begin")
    const e = action?.event
    let header: TraceViewFrame["action"]
    if (action && e?.kind === "action.begin") {
      header = {
        id: e.actionId,
        block: action.block,
        label: action.label,
        labelEn: action.labelEn,
        indexedLabel: action.indexedLabel,
        eventIds: rowIds(action),
      }
    }
    if (roots.length) {
      view.push({ tick: frame.tick + baseTick, player: Boolean(action), action: header, roots })
    }
  }
  return view
}

/** Flattens the causal rows into playback steps, counting block writes cumulatively. */
export function buildSteps(frames: readonly TraceFrame[]): Step[] {
  const steps: Step[] = []
  let writes = 0
  for (const frame of frames) {
    for (const row of frame.rows) {
      const event = row.event
      if (event.kind === "world.write") writes++
      steps.push({
        tick: event.tick,
        seq: event.seq,
        kind: event.kind,
        block: row.block?.type ?? null,
        effective: row.effective,
        pos: "targetPos" in event ? event.targetPos : event.pos,
        parent: "parent" in event ? event.parent : null,
        writes,
      })
    }
  }
  return steps
}

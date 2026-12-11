import type { EntityKind, Vec3 } from "../entity/types"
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
  Fluid,
  ItemStack,
  PickSite,
  Pos,
  Priority,
  Progress,
  Reject,
  SampleSite,
  Skip,
  State,
  Step,
  TransferMode,
  UpdateEntryKind,
} from "./types"

export type TraceViewOptions = TraceCoordinates & { baseTick?: number }
export type EventOrigin = EventId | "checkpoint"

type Origin = { origin?: EventOrigin }

/** Parameters behind one node key; every value the reader interpolates. */
export type TraceParamsMap = {
  "action.begin": Origin & { actionId: string; half?: DoorHalf }
  "bot.use.begin": Origin & { bot: string; state: State }
  "tileTick.query": Origin & { query: "isQueued" | "isTicking"; result: boolean }
  "tileTick.enqueue": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.duplicate": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.reject": Origin & { dueTick: number; delay: number; priority: Priority }
  "tileTick.dequeue": Origin
  "tileTick.limit": Origin & { completed: number; limit: number }
  "update.enqueue": Origin & { entryKind: UpdateEntryKind }
  "tileTick.execute.begin": Origin
  "tileTick.skip": Origin & { reason: Skip }
  "tileTick.cut": Origin & { dueTick: number }
  "fluidTick.enqueue": Origin & { fluid: Fluid; dueTick: number; delay: number }
  "fluidTick.duplicate": Origin & { fluid: Fluid; dueTick: number; delay: number }
  "fluidTick.reject": Origin & { fluid: Fluid; dueTick: number; delay: number }
  "fluidTick.dequeue": Origin & { fluid: Fluid }
  "fluidTick.limit": Origin & { completed: number; limit: number }
  "fluidTick.execute.begin": Origin & { fluid: Fluid }
  "fluidTick.skip": Origin & { fluid: Fluid; reason: Skip }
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
  }
  "nc.dispatch": Origin & { directionFromCore?: Dir }
  "nc.respond.begin": Origin
  "nc.drop": Origin & { reason: Reject }
  "pp.call": Origin & {
    mode: "queued" | "direct"
    neighborPos: Pos
    neighborState: State
    changed?: string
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
  "ticker.execute.begin": Origin &
    ({ progress: null } | { progress: Progress; endProgress?: Progress })
  "torch.burnout": Origin
  "transfer.begin": Origin & { mode: TransferMode; moved: ItemStack | null }
  "explosion.begin": Origin & { at: Vec3; power: number }
  "entity.spawn": Origin & { entityKind: EntityKind; item?: ItemStack }
  "entity.remove": Origin
  "entity.merge": Origin & { count: number }
  "random.pick": Origin & { site: PickSite; outcome: number; probability: number }
  "random.sample": Origin & { site: SampleSite; sample: number; samples: number }
  "random.seed": Origin & { seed: number; seeds: number }
  "randomTick.begin": Origin
  "counter.add": Origin & { color: string; item: ItemStack }
  noteParticle: Origin & { note: number; sourceEventId: EventId }
  "pp.group": { pos: Pos }
  "update.direction": { direction: Dir; changed?: string; outside?: true }
  "update.run": { directions: Dir[] }
}

export type TraceViewKey = keyof TraceParamsMap

export type NodeBase = {
  block: TraceBlock | null
  label: string | null
  indexedLabel?: string
  effective: boolean
  eventIds: EventId[]
  children: TraceViewNode[]
  /** Six-way NC registration owns the directions in the full indent layout. */
  indent?: true
  /** Rendered only by the compact (summary) layout. */
  summary?: true
  /** Hidden by the compact layout, with its children shown in its place. */
  prunable?: true
  /** Set on rows with a completion, non-prunable rows, and synthetic PP groups. */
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
    indexedLabel?: string
    eventIds: EventId[]
  }
  player: boolean
  roots: TraceViewNode[]
}

export type ViewSelection = { mode: "compact" | "full"; effectiveOnly: boolean }

/** Projects compact/full rows, transferring hidden event IDs to the nearest visible owner.
 * Failures and their scopes survive effectiveness filtering. */
export function projectView(
  frames: readonly TraceViewFrame[],
  { mode, effectiveOnly }: ViewSelection,
): TraceViewFrame[] {
  const compact = mode === "compact"
  const result: TraceViewFrame[] = []
  for (const frame of frames) {
    const absorbed: EventId[] = []
    const roots: TraceViewNode[] = []
    project(frame.roots, roots, absorbed)
    if (roots.length) {
      const action = frame.action
      result.push({
        ...frame,
        action:
          compact && action ? { ...action, eventIds: mergeIds(action.eventIds, absorbed) } : action,
        roots,
      })
    }
  }
  return result

  function absorb(node: TraceViewNode, absorbed: EventId[]) {
    absorbed.push(...node.eventIds)
    for (const child of node.children) absorb(child, absorbed)
  }

  function mergeIds(own: EventId[], absorbed: EventId[]): EventId[] {
    if (!absorbed.length) return own
    const ids = new Set(own.map((id) => id.join()))
    let merged: EventId[] | undefined
    for (const id of absorbed) {
      const key = id.join()
      if (!ids.has(key)) {
        merged ??= [...own]
        merged.push(id)
        ids.add(key)
      }
    }
    return merged ?? own
  }

  function project(nodes: readonly TraceViewNode[], result: TraceViewNode[], absorbed: EventId[]) {
    for (const node of nodes) {
      if (node.summary && !compact) {
        project(node.children, result, absorbed)
      } else if (compact && (node.key === "action.begin" || (node.prunable && !node.failure))) {
        absorbed.push(...node.eventIds)
        project(node.children, result, absorbed)
      } else if (!visible(node) && (effectiveOnly || (compact && !node.summary))) {
        absorb(node, absorbed)
      } else if (!node.children.length) {
        result.push(node)
      } else {
        const childIds: EventId[] = []
        const children: TraceViewNode[] = []
        if (compact && node.summary) {
          for (const child of node.children) absorb(child, childIds)
        } else {
          project(node.children, children, childIds)
        }
        const first = node.children[0]
        const sixWay =
          compact &&
          node.key === "nc.call" &&
          first?.key === "update.enqueue" &&
          first.params.entryKind === "SixWayEntry"
        result.push({
          ...node,
          children,
          eventIds: mergeIds(node.eventIds, childIds),
          ...(sixWay ? { indent: true } : {}),
        })
      }
    }
  }
}

const PRUNABLE: ReadonlySet<TraceViewKey> = new Set([
  "tileTick.query",
  "tileTick.dequeue",
  "tileTick.reject",
  "tileTick.limit",
  "fluidTick.dequeue",
  "fluidTick.reject",
  "fluidTick.limit",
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

function originOf(e: TraceRow["event"], baseTick: number): EventOrigin | undefined {
  if (!("fromEventId" in e) || e.fromEventId === null) return undefined
  if (Array.isArray(e.fromEventId)) return [e.fromEventId[0] + baseTick, e.fromEventId[1]]
  return "checkpoint"
}

function diffPp(response: TraceRow): string {
  const end = response.closing?.event
  if (response.event.kind !== "pp.respond.begin" || end?.kind !== "pp.respond.end") return ""
  return changes(response.event.state, end.returned)
}

function ppGroup(siblings: readonly TraceRow[], start: number) {
  const first = siblings[start]?.event
  if (first?.kind !== "pp.call" || !first.updateCore || start + PP_ORDER.length > siblings.length) {
    return
  }
  const core = first.updateCore
  for (const [i, dir] of PP_ORDER.entries()) {
    const event = siblings[start + i].event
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

type DirectionNode = Extract<TraceViewNode, { key: "update.direction" }>

const hasFailure = (node: TraceViewNode) => node.failure || node.containsFailure
const visible = (node: TraceViewNode) => node.effective || hasFailure(node)

/** Builds the full, flag-annotated view tree. Layouts decide what to hide or fold. */
export function buildTraceView(
  frames: readonly TraceFrame[],
  options: TraceViewOptions = {},
): TraceViewFrame[] {
  const baseTick = options.baseTick ?? 0

  function buildNode(row: TraceRow, children: TraceViewNode[]): TraceViewNode | undefined {
    const { event: e, label, indexedLabel, block } = row
    const key = e.kind
    if (
      key === "action.end" ||
      key === "bot.use.end" ||
      key === "tileTick.execute.end" ||
      key === "fluidTick.execute.end" ||
      key === "blockEvent.execute.end" ||
      key === "nc.respond.end" ||
      key === "pp.respond.end" ||
      key === "ticker.execute.end" ||
      key === "transfer.end" ||
      key === "explosion.end" ||
      key === "randomTick.end"
    ) {
      return undefined
    }

    const end = row.closing?.event
    const base: NodeBase = {
      block,
      label,
      indexedLabel,
      effective: row.effective,
      eventIds: rowIds(row),
      children,
    }
    if (PRUNABLE.has(key)) base.prunable = true
    if (end || !base.prunable) base.closing = true
    if (children.some(hasFailure)) base.containsFailure = true

    const eventOrigin = originOf(e, baseTick)
    const origin: Origin = eventOrigin === undefined ? {} : { origin: eventOrigin }
    switch (key) {
      case "action.begin":
        return {
          key,
          params: { ...origin, actionId: e.actionId, half: e.half },
          ...base,
        } satisfies TraceViewNode
      case "bot.use.begin":
        return {
          key,
          params: { ...origin, bot: e.bot, state: e.state },
          ...base,
        } satisfies TraceViewNode
      case "tileTick.query":
        return {
          key,
          params: { ...origin, query: e.query, result: e.result },
          ...base,
        } satisfies TraceViewNode
      case "tileTick.enqueue":
      case "tileTick.duplicate":
      case "tileTick.reject": {
        const { triggerTick, priority } = e.item
        if (key === "tileTick.duplicate") base.failure = true
        return {
          key,
          params: { ...origin, dueTick: triggerTick + baseTick, delay: e.delay, priority },
          ...base,
        } satisfies TraceViewNode
      }
      case "tileTick.dequeue":
      case "tileTick.execute.begin":
      case "nc.respond.begin":
      case "torch.burnout":
      case "randomTick.begin":
        return { key, params: origin, ...base } satisfies TraceViewNode
      case "tileTick.limit":
      case "fluidTick.limit":
        return {
          key,
          params: { ...origin, completed: e.completed, limit: e.limit },
          ...base,
        } satisfies TraceViewNode
      case "update.enqueue":
        return {
          key,
          params: { ...origin, entryKind: e.entryKind },
          ...base,
        } satisfies TraceViewNode
      case "tileTick.cut":
        return {
          key,
          params: { ...origin, dueTick: e.item.triggerTick + baseTick },
          ...base,
        } satisfies TraceViewNode
      case "tileTick.skip":
        base.failure = true
        return { key, params: { ...origin, reason: e.reason }, ...base } satisfies TraceViewNode
      case "fluidTick.enqueue":
      case "fluidTick.duplicate":
      case "fluidTick.reject": {
        const { fluid, triggerTick } = e.item
        if (key === "fluidTick.duplicate") base.failure = true
        return {
          key,
          params: { ...origin, fluid, dueTick: triggerTick + baseTick, delay: e.delay },
          ...base,
        } satisfies TraceViewNode
      }
      case "fluidTick.dequeue":
      case "fluidTick.execute.begin":
        return { key, params: { ...origin, fluid: e.item.fluid }, ...base } satisfies TraceViewNode
      case "fluidTick.skip":
        base.failure = true
        return {
          key,
          params: { ...origin, fluid: e.item.fluid, reason: e.reason },
          ...base,
        } satisfies TraceViewNode
      case "blockEvent.enqueue":
      case "blockEvent.duplicate":
      case "blockEvent.dequeue": {
        const { eventType, data } = e.key
        if (key === "blockEvent.duplicate") base.failure = true
        return { key, params: { ...origin, eventType, data }, ...base } satisfies TraceViewNode
      }
      case "blockEvent.skip": {
        const { eventType, data } = e.key
        base.failure = true
        return {
          key,
          params: { ...origin, eventType, data, reason: e.reason },
          ...base,
        } satisfies TraceViewNode
      }
      case "blockEvent.reject": {
        const { eventType, data } = e.key
        return {
          key,
          params: { ...origin, eventType, data, reason: e.reason },
          ...base,
        } satisfies TraceViewNode
      }
      case "blockEvent.execute.begin": {
        const handled = end?.kind === "blockEvent.execute.end" ? end.handled : undefined
        const reason =
          end?.kind === "blockEvent.execute.end" && !end.handled ? end.reason : undefined
        if (handled === false) base.failure = true
        const { eventType, data } = e.key
        return {
          key,
          params: { ...origin, eventType, data, handled, reason },
          ...base,
        } satisfies TraceViewNode
      }
      case "nc.call": {
        const params: TraceParamsMap[typeof key] = {
          ...origin,
          pos: e.updateCore ?? e.targetPos ?? undefined,
          source: e.sourceBlock,
        }
        if (e.updateCore) params.core = true
        return { key, params, ...base } satisfies TraceViewNode
      }
      case "nc.dispatch":
        return {
          key,
          params: { ...origin, directionFromCore: e.directionFromCore ?? undefined },
          ...base,
        } satisfies TraceViewNode
      case "nc.drop":
      case "pp.drop":
        return { key, params: { ...origin, reason: e.reason }, ...base } satisfies TraceViewNode
      case "pp.call": {
        const registration = row.children.find((child) => child.event.kind === "update.enqueue")
        const response = (registration ?? row).children.find(
          (child) => child.event.kind === "pp.respond.begin",
        )
        const changed = response ? diffPp(response) || undefined : undefined
        const { mode, neighborPos, neighborState } = e
        return {
          key,
          params: { ...origin, mode, neighborPos, neighborState, changed },
          ...base,
        } satisfies TraceViewNode
      }
      case "pp.respond.begin": {
        const returned = end?.kind === "pp.respond.end" ? end.returned : undefined
        return {
          key,
          params: { ...origin, callbackDirection: e.callbackDirection, returned },
          ...base,
        } satisfies TraceViewNode
      }
      case "world.write": {
        const before = e.before.state
        const after = e.after.state
        const params: TraceParamsMap[typeof key] = {
          ...origin,
          before,
          after,
          changed: changes(before, after),
        }
        if (e.phase === "between_ticks") params.player = true
        return { key, params, ...base } satisfies TraceViewNode
      }
      case "world.comparatorOutput":
        return {
          key,
          params: { ...origin, before: e.before, after: e.after },
          ...base,
        } satisfies TraceViewNode
      case "world.inventory":
        return {
          key,
          params: { ...origin, slot: e.slot, before: e.before, after: e.after },
          ...base,
        } satisfies TraceViewNode
      case "dispense":
        return { key, params: { ...origin, slot: e.slot }, ...base } satisfies TraceViewNode
      case "ticker.register":
        return {
          key,
          params: { ...origin, list: e.list, replaced: e.replaced },
          ...base,
        } satisfies TraceViewNode
      case "ticker.remove":
        return { key, params: { ...origin, reason: e.reason }, ...base } satisfies TraceViewNode
      case "ticker.skip":
        return { key, params: { ...origin, reason: e.reason }, ...base } satisfies TraceViewNode
      case "ticker.execute.begin": {
        if (e.motion === null) return { key, params: { ...origin, progress: null }, ...base }
        const endProgress = end?.kind === "ticker.execute.end" ? end.motion?.progress : undefined
        return {
          key,
          params: { ...origin, progress: e.motion.progress, endProgress },
          ...base,
        } satisfies TraceViewNode
      }
      case "transfer.begin":
        if (end?.kind !== "transfer.end") throw new Error("Missing transfer completion")
        return { key, params: { ...origin, mode: e.mode, moved: end.moved }, ...base }
      case "explosion.begin":
        return { key, params: { ...origin, at: e.origin, power: e.power }, ...base }
      case "entity.spawn":
        return { key, params: { ...origin, entityKind: e.entityKind, item: e.item }, ...base }
      case "entity.remove":
        return { key, params: origin, ...base }
      case "entity.merge":
        return { key, params: { ...origin, count: e.count }, ...base }
      case "random.pick":
        return {
          key,
          params: {
            ...origin,
            site: e.site,
            outcome: e.outcome,
            probability: e.weights[e.outcome],
          },
          ...base,
        }
      case "random.sample":
        return {
          key,
          params: { ...origin, site: e.site, sample: e.sample, samples: e.samples },
          ...base,
        }
      case "random.seed":
        return { key, params: { ...origin, seed: e.seed, seeds: e.seeds }, ...base }
      case "counter.add":
        return { key, params: { ...origin, color: e.color, item: e.item }, ...base }
      case "noteParticle":
        return {
          key,
          params: { ...origin, note: e.note, sourceEventId: e.sourceEventId },
          ...base,
        } satisfies TraceViewNode
      default: {
        const unhandled: never = key
        throw new Error(`Unhandled trace event kind: ${unhandled}`)
      }
    }
  }

  /** Folds a run of invisible directions into one compact summary node. */
  function fold(directions: DirectionNode[]): TraceViewNode[] {
    const result: TraceViewNode[] = []
    for (const node of directions) {
      if (visible(node)) {
        result.push(node)
        continue
      }
      const last = result.at(-1)
      if (last?.key === "update.run") {
        last.params.directions.push(node.params.direction)
        last.eventIds.push(...node.eventIds)
        last.children.push(node)
      } else {
        result.push({
          key: "update.run",
          params: { directions: [node.params.direction] },
          block: null,
          label: null,
          effective: false,
          eventIds: [...node.eventIds],
          children: [node],
          summary: true,
        } satisfies TraceViewNode)
      }
    }
    return result
  }

  function direction(
    row: TraceRow,
    dir: Dir,
    pp: boolean,
    projected: ReadonlyMap<TraceRow, TraceViewNode>,
  ): DirectionNode {
    const entry = pp
      ? row.children.find((child) => child.event.kind === "update.enqueue")
      : undefined
    const response = (entry ?? row).children.find(
      (child) => child.event.kind === (pp ? "pp.respond.begin" : "nc.respond.begin"),
    )
    const endpoint =
      response ?? (entry ?? row).children.find((child) => child.event.kind === "pp.drop") ?? row
    const call = pp ? projected.get(row) : undefined
    const details = siblings(row.children, projected)
    const params: TraceParamsMap["update.direction"] = { direction: dir }
    if (call?.key === "pp.call" && call.params.changed) params.changed = call.params.changed
    if (row.event.kind === "nc.drop" || row.event.kind === "pp.drop") params.outside = true
    const node: DirectionNode = {
      key: "update.direction",
      params,
      block: endpoint.block,
      label: endpoint.label,
      indexedLabel: endpoint.indexedLabel,
      effective: row.effective,
      eventIds: rowIds(row),
      children: details,
    } satisfies TraceViewNode
    if (entry) {
      node.eventIds.push(...rowIds(entry))
      for (const child of entry.children) node.eventIds.push(...rowIds(child))
    }
    if (details.some(hasFailure)) node.containsFailure = true
    return node
  }

  function siblings(
    rows: readonly TraceRow[],
    projected: ReadonlyMap<TraceRow, TraceViewNode>,
  ): TraceViewNode[] {
    const nodes: TraceViewNode[] = []
    let next = 0
    for (const [i, row] of rows.entries()) {
      if (i < next) continue
      const group = ppGroup(rows, i)
      if (!group) {
        const node = projected.get(row)
        if (node !== undefined) nodes.push(node)
        continue
      }
      const dirs = PP_ORDER.map((dir, offset) => direction(rows[i + offset], dir, true, projected))
      next = i + PP_ORDER.length
      const node: TraceViewNode = {
        key: "pp.group",
        params: { pos: group },
        block: null,
        label: null,
        effective: dirs.some((d) => d.effective),
        eventIds: dirs.flatMap((d) => d.eventIds),
        children: fold(dirs),
        closing: true,
      } satisfies TraceViewNode
      if (dirs.some(hasFailure)) node.containsFailure = true
      nodes.push(node)
    }
    return nodes
  }

  const view: TraceViewFrame[] = []
  for (const frame of frames) {
    const projected = new Map<TraceRow, TraceViewNode>()
    const hasWrite = new Set<TraceRow>()
    for (let i = frame.rows.length - 1, row = frame.rows[i]; row; row = frame.rows[--i]) {
      const e = row.event
      if (e.kind === "world.write" || row.children.some((child) => hasWrite.has(child))) {
        hasWrite.add(row)
      }
      const children = siblings(row.children, projected)
      const node = buildNode(row, children)
      if (!node) continue
      if (e.kind === "ticker.execute.begin" && e.motion !== null && !hasWrite.has(row)) {
        node.prunable = true
      }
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
          const registration = projected.get(entry)
          if (!registration) throw new Error("Missing six-way NC registration")
          node.children = [
            { ...registration, children: [], containsFailure: undefined },
            ...updates,
          ]
          node.eventIds.push(...rowIds(entry))
          if (updates.length) node.indent = true
          if (dirs.some(hasFailure)) node.containsFailure = true
        }
      }
      projected.set(row, node)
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
        phase: event.phase,
        block: row.block?.type ?? null,
        effective: row.effective,
        pos:
          event.kind === "transfer.begin" || event.kind === "transfer.end"
            ? (row.block?.pos ?? null)
            : "targetPos" in event
              ? event.targetPos
              : event.pos,
        parent: "parent" in event ? event.parent : null,
        writes,
      })
    }
  }
  return steps
}

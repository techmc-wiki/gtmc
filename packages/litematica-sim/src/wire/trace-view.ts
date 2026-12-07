import {
  blockLabel,
  formatTracePosition,
  registryId,
  traceBlockName,
  type TraceBlock,
  type TraceCoordinates,
  type TraceFrame,
  type TraceRow,
} from "./trace"
import type { BlockEventFailure, Dir, EventId, ItemStack, Pos, State } from "./types"

export type TraceViewOptions = TraceCoordinates & {
  baseTick?: number
  mode?: "compact" | "full"
  effectiveOnly?: boolean
}

type Line = { text: string; treeText?: string }
export type TraceViewNode = Line & {
  kind: TraceRow["event"]["kind"] | "pp.group" | "update.direction" | "update.run"
  block: TraceBlock | null
  label: string | null
  indexedLabel?: string
  effective: boolean
  eventIds: EventId[]
  children: TraceViewNode[]
  /** Alternate grouping for the indent layout, when registration details wrap the directions. */
  indentChildren?: TraceViewNode[]
  closing?: Line
  direction?: Dir
  directions?: Dir[]
  reason?: BlockEventFailure
  changed?: string
  /** Explicit diagnostics that survive compact pruning, without becoming world changes. */
  failure?: true
  /** Propagates failure visibility through otherwise inert enclosing scopes. */
  containsFailure?: true
}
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

const FAILURE_TEXT: Record<BlockEventFailure, string> = {
  extend_unpowered: "活塞已失去信号，取消伸出",
  retract_powered: "活塞重新得电，取消收回",
  push_failed: "推动受阻或超出推动上限",
  missing_custom_sound: "缺少自定义音效",
  no_handler: "方块未处理此事件",
}
const DIRECTION: Record<Dir, string> = {
  west: "西",
  east: "东",
  north: "北",
  south: "南",
  up: "上",
  down: "下",
}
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

function stackText(stack: ItemStack | null, compact: boolean): string {
  const space = compact ? "" : " "
  return stack
    ? `${stack.id}${space}×${stack.count}${stack.tag === null ? "" : ` ${stack.tag}`}`
    : "空"
}

function describe(e: TraceRow["event"], options: TraceViewOptions, compact: boolean): string {
  switch (e.kind) {
    case "action.begin":
      return `玩家操作开始：${e.actionId}${e.half ? ` (${e.half})` : ""}`
    case "action.end":
      return "玩家操作结束"
    case "scheduled.query":
      return `查询计划刻事件：${e.query}=${e.result}`
    case "scheduled.enqueue":
    case "scheduled.duplicate":
    case "scheduled.reject": {
      const due = e.item.triggerTick + (options.baseTick ?? 0)
      if (compact) {
        return e.kind === "scheduled.duplicate"
          ? `添加计划刻事件失败：已在队列（请求到期刻 ${due}）`
          : `添加计划刻事件（到期刻 ${due}，+${e.delay}）`
      }
      const verb =
        e.kind === "scheduled.enqueue"
          ? "添加"
          : e.kind === "scheduled.duplicate"
            ? "重复添加"
            : "拒绝添加"
      return `${verb}计划刻事件（${e.kind === "scheduled.duplicate" ? "请求" : ""}到期刻 ${due}，延迟 ${e.delay}，优先级 ${e.item.priority}）${e.kind === "scheduled.reject" ? "：仿真域外" : ""}`
    }
    case "scheduled.dequeue":
      return "计划刻事件出队"
    case "scheduled.limit":
      return `达到计划刻执行上限（${e.completed}/${e.limit}）`
    case "tile.execute.begin":
      return "执行计划刻事件 @计划刻"
    case "tile.execute.end":
      return "执行计划刻事件结束"
    case "tile.skip":
      return compact ? "执行计划刻事件失败：方块类型不符" : "跳过计划刻事件：方块类型不符"
    case "blockEvent.enqueue":
    case "blockEvent.duplicate":
    case "blockEvent.reject":
    case "blockEvent.dequeue":
    case "blockEvent.skip":
    case "blockEvent.execute.begin": {
      const name = `方块事件（类型 ${e.key.eventType}，数据 ${e.key.data}）`
      switch (e.kind) {
        case "blockEvent.enqueue":
          return `添加${name}`
        case "blockEvent.duplicate":
          return compact ? `添加${name}失败：已在队列` : `重复添加${name}`
        case "blockEvent.reject":
          return `拒绝添加${name}：仿真域外`
        case "blockEvent.dequeue":
          return `${name}出队`
        case "blockEvent.skip":
          return compact ? `执行${name}失败：方块类型不符` : `跳过${name}：方块类型不符`
        case "blockEvent.execute.begin":
          return `执行${name} @方块事件`
      }
      break
    }
    case "blockEvent.execute.end":
      return e.handled
        ? "执行方块事件结束"
        : `执行方块事件结束：未处理（${FAILURE_TEXT[e.reason]}）`
    case "update.enqueue":
      return `登记更新器条目：${e.entryKind}`
    case "nc.call": {
      const source = traceBlockName(e.sourceBlock)
      const pos = e.updateCore ?? e.targetPos
      if (!pos) return `发出 NC 更新：来自 ${source}`
      const where = e.updateCore ? "更新核" : "目标"
      return `发出 NC 更新：${where} ${formatTracePosition(pos, options)}${compact && e.updateCore ? "" : `，来自 ${source}`}`
    }
    case "nc.dispatch":
      return `派发 NC 更新${e.directionFromCore ? `：${e.directionFromCore}` : ""}`
    case "nc.respond.begin":
      return "响应 NC 更新开始"
    case "nc.respond.end":
      return "响应 NC 更新结束"
    case "nc.drop":
      return "丢弃 NC 更新：目标在仿真域外"
    case "pp.call":
      return `发出 PP 更新${e.mode === "direct" ? "（直接调用）" : ""}：来自 ${blockLabel(e.neighborState, e.neighborPos, options)}`
    case "pp.respond.begin":
      return `响应 PP 更新开始：${e.callbackDirection}`
    case "pp.respond.end":
      return `响应 PP 更新结束：返回 ${e.returned ?? "minecraft:air"}`
    case "pp.drop":
      return "丢弃 PP 更新：目标在仿真域外"
    case "world.write": {
      const difference = changes(e.before.state, e.after.state)
      return (
        (difference ? `状态改变：${difference}` : "状态未改变") +
        (!compact && e.phase === "between_ticks" ? " @玩家操作" : "")
      )
    }
    case "world.comparatorOutput":
      return `${compact ? "比较器输出 " : "输出能量等级改变："}${e.before} → ${e.after}`
    case "world.inventory":
      return `${compact ? `库存 槽${e.slot}：` : `库存改变：槽位 ${e.slot}，`}${stackText(e.before, compact)} → ${stackText(e.after, compact)}`
    case "dispense":
      return e.slot < 0 ? "发射：库存为空" : `发射：选中槽位 ${e.slot}`
    case "ticker.register":
      return compact
        ? "活塞运动开始"
        : `登记方块实体刻：${e.list === "active" ? "运行队列" : "待处理队列"}${e.replaced ? "（替换）" : ""}`
    case "ticker.remove":
      return `移除方块实体刻：${{ replaced: "替换", finish: "提前到位", landed: "到位" }[e.reason]}`
    case "ticker.skip":
      return "跳过方块实体刻：方块状态无效"
    case "ticker.execute.begin":
      return compact ? "活塞到位" : `执行方块实体刻 @方块实体刻（进度 ${e.motion.progress}）`
    case "ticker.execute.end":
      return `执行方块实体刻结束${e.motion ? `（进度 ${e.motion.progress}）` : ""}`
    case "torch.burnout":
      return "记录红石火把烧毁"
    case "noteParticle":
      return `发出音符粒子：note=${e.note}`
  }
}

function originText(e: TraceRow["event"], baseTick: number): string {
  const origin = "fromEventId" in e && e.fromEventId
  if (!origin) return ""
  return Array.isArray(origin) ? `（来自刻 ${origin[0] + baseTick} 的登记）` : "（入口已有）"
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

/** Projects causal rows into the shared, serializable log model. JSONL uses the causal rows directly. */
export function buildTraceView(
  frames: readonly TraceFrame[],
  options: TraceViewOptions = {},
): TraceViewFrame[] {
  const compact = options.mode !== "full"
  const baseTick = options.baseTick ?? 0
  const keep = (n: TraceViewNode) =>
    n.effective || (compact && Boolean(n.failure || n.containsFailure))

  function base(row: TraceRow, children: TraceViewNode[]): TraceViewNode {
    const { event, label, indexedLabel, block, closing } = row
    const text = describe(event, options, compact) + (compact ? "" : originText(event, baseTick))
    const node: TraceViewNode = {
      kind: event.kind,
      block,
      label,
      indexedLabel,
      text,
      effective: row.effective,
      eventIds: rowIds(row),
      children,
    }
    if (!compact) {
      if (event.kind === "nc.respond.begin") node.treeText = "响应 NC 更新"
      if (event.kind === "pp.respond.begin") {
        node.treeText = `响应 PP 更新：${event.callbackDirection}`
      }
      if (closing) {
        const end = describe(closing.event, options, false)
        node.closing = {
          text: end + originText(closing.event, baseTick),
          treeText: end.replace("结束", "完成"),
        }
      } else if (event.kind === "nc.call" || event.kind === "pp.call") {
        node.closing = {
          text: event.kind === "nc.call" && event.updateCore ? "发出更新结束" : "",
          treeText: event.kind === "nc.call" ? "NC 更新完成" : "PP 更新完成",
        }
      }
    }
    if (children.some((child) => child.failure || child.containsFailure)) {
      node.containsFailure = true
    }
    return node
  }

  function collapse(directions: TraceViewNode[]): TraceViewNode[] {
    const result: TraceViewNode[] = []
    for (const node of directions) {
      if (!compact || visible(node)) {
        if (!options.effectiveOnly || keep(node)) result.push(node)
      } else if (!options.effectiveOnly) {
        const prev = result.at(-1)
        if (prev?.kind === "update.run") {
          prev.text = `${prev.text.slice(0, -1)}, ${node.text}]`
          prev.eventIds.push(...node.eventIds)
          prev.directions!.push(node.direction!)
        } else {
          result.push({
            kind: "update.run",
            text: `[${node.text}]`,
            block: null,
            label: null,
            effective: false,
            eventIds: node.eventIds,
            directions: [node.direction!],
            children: [],
          })
        }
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
    const details = siblings(compact ? (response?.children ?? []) : row.children, projected)
    if (compact && pp) {
      details.push(
        ...siblings(
          row.children.filter((child) => child !== entry && child !== response),
          projected,
        ),
      )
    }
    const node = base(row, details)
    node.kind = "update.direction"
    node.direction = dir
    node.block = endpoint.block
    node.label = endpoint.label
    node.indexedLabel = endpoint.indexedLabel
    node.text = DIRECTION[dir]
    if (!compact && (row.event.kind === "nc.drop" || row.event.kind === "pp.drop")) {
      node.text = `${DIRECTION[dir]}（目标在仿真域外）`
    }
    if (compact && difference) node.changed = difference
    if (compact) {
      const folded = entry ? [entry, ...entry.children] : row.children
      for (const child of folded) node.eventIds.push(...rowIds(child))
    }
    delete node.closing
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
      if (compact && !dirs.some(visible)) continue
      const effective = dirs.some((d) => d.effective)
      const children = collapse(dirs)
      if (!children.length) continue
      const group: TraceViewNode = {
        kind: "pp.group",
        text: `发出 PP 更新：更新核 ${formatTracePosition(core, options)}`,
        block: null,
        label: null,
        effective,
        eventIds: dirs.flatMap((d) => d.eventIds),
        children,
        closing: { text: "PP 更新完成" },
      }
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
      const end = row.closing?.event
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
          const updates = collapse(dirs)
          if (compact) {
            node.label = null
            node.block = null
            delete node.indexedLabel
            node.children = updates
            node.eventIds.push(...rowIds(entry))
            node.closing = { text: "NC 更新完成" }
          } else {
            const registration = base(entry, [])
            node.children = [registration, ...updates]
            if (updates.length) node.indentChildren = [{ ...registration, children: updates }]
          }
          if (dirs.some((d) => d.failure || d.containsFailure)) node.containsFailure = true
        }
      }
      if (compact) {
        if (
          e.kind === "scheduled.duplicate" ||
          e.kind === "blockEvent.duplicate" ||
          e.kind === "tile.skip" ||
          e.kind === "blockEvent.skip"
        ) {
          node.failure = true
        }
        if (end?.kind === "blockEvent.execute.end" && !end.handled) {
          node.failure = true
          node.reason = end.reason
          node.closing = { text: `执行失败：${FAILURE_TEXT[end.reason]}` }
        }
        switch (e.kind) {
          case "scheduled.query":
          case "scheduled.dequeue":
          case "scheduled.reject":
          case "scheduled.limit":
          case "blockEvent.dequeue":
          case "blockEvent.reject":
          case "ticker.skip":
          case "ticker.remove":
          case "dispense":
          case "nc.drop":
          case "pp.drop":
            projected.set(row, children)
            continue
          case "ticker.execute.begin":
            if (!hasWrite.has(row)) {
              projected.set(row, children)
              continue
            }
            break
          case "nc.respond.begin":
          case "pp.respond.begin":
          case "nc.dispatch":
          case "update.enqueue":
            projected.set(row, children)
            continue
          case "pp.call": {
            const registration = row.children.find((child) => child.event.kind === "update.enqueue")
            const response = (registration ?? row).children.find(
              (child) => child.event.kind === "pp.respond.begin",
            )
            const diff = response && diffPp(response)
            if (response) {
              if (registration) node.eventIds.push(...rowIds(registration))
              node.eventIds.push(...rowIds(response))
            }
            if (diff) {
              node.text += ` → 改为 ${diff}`
            }
            break
          }
        }
        if (!keep(node)) {
          projected.set(row, [])
          continue
        }
      } else if (options.effectiveOnly && !node.effective) {
        projected.set(row, [])
        continue
      }
      projected.set(row, [node])
    }
    let roots = siblings(frame.roots, projected)
    const action = frame.roots.find((row) => row.event.kind === "action.begin")
    const e = action?.event
    let header: TraceViewFrame["action"]
    if (compact && action && e?.kind === "action.begin") {
      header = {
        id: e.actionId,
        block: action.block,
        label: action.label,
        indexedLabel: action.indexedLabel,
        eventIds: rowIds(action),
      }
      roots = roots.flatMap((node) => (node.kind === "action.begin" ? node.children : [node]))
    }
    if (roots.length) {
      view.push({ tick: frame.tick + baseTick, player: Boolean(action), action: header, roots })
    }
  }
  return view
}

import {
  blockLabel,
  formatTracePosition,
  registryId,
  traceBlockName,
  type TraceCoordinates,
  type TraceFrame,
  type TraceRow,
} from "./trace"
import type { ItemStack, Pos, State } from "./types"

export type TraceTextOptions = TraceCoordinates & {
  baseTick?: number
  effectiveOnly?: boolean
  indexedLabels?: boolean
  style?: "tree" | "indent"
}

function properties(state: State): string[] {
  const start = state?.indexOf("[") ?? -1
  return state !== null && start >= 0 ? state.slice(start + 1, -1).split(",") : []
}

function stateChange(before: State, after: State): string {
  const old = new Set(properties(before))
  const next = properties(after).filter((prop) => !old.has(prop))
  const fromBlock = registryId(before)
  const toBlock = registryId(after)
  if (fromBlock !== toBlock) next.unshift(`${fromBlock} → ${toBlock}`)
  return next.length ? `状态改变：${next.join(", ")}` : "状态未改变"
}

function describeStack(stack: ItemStack | null): string {
  return stack ? `${stack.id} ×${stack.count}${stack.tag === null ? "" : ` ${stack.tag}`}` : "空"
}

function describe(row: TraceRow, options: TraceTextOptions): string {
  const e = row.event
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
      const verb =
        e.kind === "scheduled.enqueue"
          ? "添加"
          : e.kind === "scheduled.duplicate"
            ? "重复添加"
            : "拒绝添加"
      return `${verb}计划刻事件（到期刻 ${e.item.triggerTick + (options.baseTick ?? 0)}，延迟 ${e.delay}，优先级 ${e.item.priority}）${e.kind === "scheduled.reject" ? "：仿真域外" : ""}`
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
      return "跳过计划刻事件：方块类型不符"
    case "blockEvent.enqueue":
    case "blockEvent.duplicate":
    case "blockEvent.reject":
    case "blockEvent.dequeue":
    case "blockEvent.skip":
    case "blockEvent.execute.begin":
    case "blockEvent.execute.end": {
      const name = `方块事件（类型 ${e.key.eventType}，数据 ${e.key.data}）`
      switch (e.kind) {
        case "blockEvent.enqueue":
          return `添加${name}`
        case "blockEvent.duplicate":
          return `重复添加${name}`
        case "blockEvent.reject":
          return `拒绝添加${name}：仿真域外`
        case "blockEvent.dequeue":
          return `${name}出队`
        case "blockEvent.skip":
          return `跳过${name}：方块类型不符`
        case "blockEvent.execute.begin":
          return `执行${name} @方块事件`
        case "blockEvent.execute.end":
          return `执行方块事件结束${e.handled ? "" : "：未处理"}`
      }
      break
    }
    case "update.enqueue":
      return `登记更新器条目：${e.entryKind}`
    case "nc.call": {
      const source = traceBlockName(e.sourceBlock)
      const pos = e.updateCore ?? e.targetPos
      if (!pos) return `发出 NC 更新：来自 ${source}`
      const where = e.updateCore ? "更新核" : "目标"
      return `发出 NC 更新：${where} ${formatTracePosition(pos, options)}，来自 ${source}`
    }
    case "nc.dispatch":
      return `派发 NC 更新${e.directionFromCore ? `：${e.directionFromCore}` : ""}`
    case "nc.respond.begin":
      return "响应 NC 更新开始"
    case "nc.respond.end":
      return "响应 NC 更新结束"
    case "nc.drop":
      return "丢弃 NC 更新：目标在仿真域外"
    case "pp.call": {
      const neighbor = blockLabel(e.neighborState, e.neighborPos, options)
      return `发出 PP 更新${e.mode === "direct" ? "（直接调用）" : ""}：来自 ${neighbor}`
    }
    case "pp.respond.begin":
      return `响应 PP 更新开始：${e.callbackDirection}`
    case "pp.respond.end":
      return `响应 PP 更新结束：返回 ${e.returned ?? "minecraft:air"}`
    case "pp.drop":
      return "丢弃 PP 更新：目标在仿真域外"
    case "world.write":
      return (
        stateChange(e.before.state, e.after.state) +
        (e.phase === "between_ticks" ? " @玩家操作" : "")
      )
    case "world.comparatorOutput":
      return `输出能量等级改变：${e.before} → ${e.after}`
    case "world.inventory":
      return `库存改变：槽位 ${e.slot}，${describeStack(e.before)} → ${describeStack(e.after)}`
    case "dispense":
      return e.slot < 0 ? "发射：库存为空" : `发射：选中槽位 ${e.slot}`
    case "ticker.register":
      return `登记方块实体刻：${e.list === "active" ? "运行队列" : "待处理队列"}${e.replaced ? "（替换）" : ""}`
    case "ticker.remove":
      return `移除方块实体刻：${{ replaced: "替换", finish: "提前到位", landed: "到位" }[e.reason]}`
    case "ticker.skip":
      return "跳过方块实体刻：方块状态无效"
    case "ticker.execute.begin":
      return `执行方块实体刻 @方块实体刻（进度 ${e.motion.progress}）`
    case "ticker.execute.end":
      return `执行方块实体刻结束${e.motion ? `（进度 ${e.motion.progress}）` : ""}`
    case "torch.burnout":
      return "记录红石火把烧毁"
    case "noteParticle":
      return `发出音符粒子：note=${e.note}`
  }
}

function originText(row: TraceRow, baseTick: number): string {
  const event = row.event
  const origin = "fromEventId" in event && event.fromEventId
  if (!origin) return ""
  return Array.isArray(origin) ? `（来自刻 ${origin[0] + baseTick} 的登记）` : "（入口已有）"
}

const PP_DIRECTIONS = ["west", "east", "north", "south", "down", "up"] as const

function ppGroupCore(siblings: readonly TraceRow[], end: number): Pos | undefined {
  const start = end - PP_DIRECTIONS.length + 1
  const first = siblings[start]?.event
  if (first?.kind !== "pp.call" || !first.updateCore) return
  const core = first.updateCore
  for (const [i, direction] of PP_DIRECTIONS.entries()) {
    const event = siblings[start + i]!.event
    if (
      event.kind !== "pp.call" ||
      event.mode !== first.mode ||
      !event.updateCore ||
      event.parent?.[0] !== first.parent?.[0] ||
      event.parent?.[1] !== first.parent?.[1] ||
      event.updateCore[0] !== core[0] ||
      event.updateCore[1] !== core[1] ||
      event.updateCore[2] !== core[2] ||
      (event.directionFromCore ?? event.callbackDirection) !== direction
    ) {
      return
    }
  }
  return core
}

/** Prints causal subtrees; use JSONL for strict sidecar order. */
export function formatTraceText(
  frames: readonly TraceFrame[],
  options: TraceTextOptions = {},
): string {
  const { baseTick = 0, effectiveOnly = false, indexedLabels = false, style = "tree" } = options
  const tree = style === "tree"
  const lines: string[] = []
  type Branch = { prefix: string; depth: number; last: boolean; parentLabel?: string }
  type Task = Branch &
    (
      | { row: TraceRow; direction?: (typeof PP_DIRECTIONS)[number] }
      | { closing: string; effective: boolean; label?: string }
      | { core: Pos; siblings: readonly TraceRow[]; start: number; effective: boolean }
    )
  const pending: Task[] = []
  function pushSiblings(
    siblings: readonly TraceRow[],
    prefix: string,
    depth: number,
    parentLabel?: string,
  ) {
    let last = true
    for (let i = siblings.length - 1; i >= 0; i--) {
      const core = ppGroupCore(siblings, i)
      if (core) {
        const start = i - PP_DIRECTIONS.length + 1
        let effective = false
        for (let j = start; j <= i; j++) effective ||= siblings[j]!.effective
        if (!effectiveOnly || effective) {
          pending.push({ core, siblings, start, effective, prefix, depth, last, parentLabel })
          last = false
        }
        i = start
      } else {
        const row = siblings[i]!
        if (effectiveOnly && !row.effective) continue
        pending.push({ row, prefix, depth, last, parentLabel })
        last = false
      }
    }
  }
  for (const { tick, roots } of frames) {
    if (!roots.some((row) => !effectiveOnly || row.effective)) continue
    const player = tick === 0 && roots.some((row) => row.event.kind === "action.begin")
    lines.push(`[游戏刻 ${tick + baseTick}]${player ? " @玩家操作" : ""}`)
    pushSiblings(roots, "", 0)
    while (pending.length) {
      const task = pending.pop()!
      if ("closing" in task) {
        const { closing, effective, prefix, label } = task
        const text = tree
          ? `* ${closing} *`
          : `${label === undefined ? "" : `[${label}] `}${closing}`
        lines.push(`${prefix}${text}${effective ? "" : " [无效]"}`)
        continue
      }
      const { prefix, depth, last, parentLabel } = task
      const root = depth === 0
      const childPrefix = root ? "" : `${prefix}${last ? "    " : "│   "}`
      const lead = tree ? `${prefix}${root ? "" : last ? "└── " : "├── "}` : "  ".repeat(depth + 1)
      if ("core" in task) {
        const { core, siblings, start, effective } = task
        const ineffective = effective ? "" : " [无效]"
        lines.push(
          `${lead}发出 PP 更新：更新核 ${formatTracePosition(core, options)}${tree && root ? "：" : ""}${ineffective}`,
        )
        pending.push({
          closing: "PP 更新完成",
          effective,
          prefix: tree ? childPrefix : lead,
          depth,
          last: true,
        })
        let lastDirection = true
        for (let i = PP_DIRECTIONS.length - 1; i >= 0; i--) {
          const row = siblings[start + i]!
          if (effectiveOnly && !row.effective) continue
          pending.push({
            row,
            direction: PP_DIRECTIONS[i]!,
            prefix: childPrefix,
            depth: depth + 1,
            last: lastDirection,
          })
          lastDirection = false
        }
        continue
      }
      const { row, direction } = task
      const label = indexedLabels ? (row.indexedLabel ?? row.label) : row.label
      const ineffective = row.effective ? "" : " [无效]"
      const name =
        !tree || root || direction !== undefined || label !== parentLabel ? `[${label}] ` : ""
      const kind = row.event.kind
      const title =
        direction && kind === "pp.call"
          ? `${direction}：发出 PP 更新`
          : tree && kind === "nc.respond.begin"
            ? "响应 NC 更新"
            : tree && kind === "pp.respond.begin"
              ? `响应 PP 更新：${row.event.callbackDirection}`
              : describe(row, options)
      const colon =
        tree && root && row.children.some((child) => !effectiveOnly || child.effective) ? "：" : ""
      lines.push(`${lead}${name}${title}${originText(row, baseTick)}${colon}${ineffective}`)

      const end = row.closing
      const call =
        row.event.kind === "nc.call" || row.event.kind === "pp.call" ? row.event : undefined
      if (
        end ||
        (call && direction === undefined && (tree || (call.kind === "nc.call" && call.updateCore)))
      ) {
        let text: string
        if (end) {
          const description = describe(end, options)
          text = tree
            ? description.replace("结束", "完成")
            : description + originText(end, baseTick)
        } else {
          text = tree ? (call?.kind === "nc.call" ? "NC 更新完成" : "PP 更新完成") : "发出更新结束"
        }
        pending.push({
          closing: text,
          effective: row.effective,
          label,
          prefix: tree ? childPrefix : lead,
          depth,
          last: true,
        })
      }
      pushSiblings(row.children, childPrefix, depth + 1, label)
    }
  }
  return lines.length ? `${lines.join("\n")}\n` : ""
}

/** Preserves all wire fields, including B coordinates and local event IDs, in sidecar order. */
export function formatTraceJsonl(frames: readonly TraceFrame[]): string {
  const lines: string[] = []
  for (const frame of frames) {
    for (const { event, label, effective, depth } of frame.rows) {
      lines.push(JSON.stringify({ ...event, label, effective, depth }))
    }
  }
  return lines.length ? `${lines.join("\n")}\n` : ""
}

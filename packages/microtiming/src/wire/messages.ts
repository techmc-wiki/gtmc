import { blockLabel, formatTracePosition, traceBlockName } from "./trace"
import type { TraceViewKey } from "./trace-view"
import type { BlockEventFailure, Dir, ItemStack, Pos, State } from "./types"

export type TraceLang = "zh" | "en"

/** Text templates; `text` is the detail rendering, `compact` and `tree` override it. */
export type TraceMessage = {
  text: string
  compact?: string
  tree?: string
  compactTree?: string
  coreText?: string
  coreCompact?: string
  directionText?: string
  halfText?: string
  directText?: string
  replacedText?: string
  changedText?: string
  empty?: string
  unchanged?: string
  noPos?: string
  closing?: string
  closingTree?: string
  closingProgress?: string
  closingProgressTree?: string
  failedClosing?: string
  failedClosingTree?: string
  failedCompact?: string
  failedCompactTree?: string
}

const ZH: Record<TraceViewKey, TraceMessage> = {
  "action.begin": {
    text: "玩家操作开始：{actionId}",
    halfText: "玩家操作开始：{actionId} ({half})",
    closing: "玩家操作结束",
    closingTree: "玩家操作完成",
  },
  "tileTick.query": { text: "查询计划刻事件：{query}={result}" },
  "tileTick.enqueue": {
    text: "添加计划刻事件（到期刻 {dueTick}，延迟 {delay}，优先级 {priority}）",
    compact: "添加计划刻事件（到期刻 {dueTick}，+{delay}）",
  },
  "tileTick.duplicate": {
    text: "重复添加计划刻事件（请求到期刻 {dueTick}，延迟 {delay}，优先级 {priority}）",
    compact: "添加计划刻事件失败：已在队列（请求到期刻 {dueTick}）",
  },
  "tileTick.reject": {
    text: "拒绝添加计划刻事件（到期刻 {dueTick}，延迟 {delay}，优先级 {priority}）：仿真域外",
    compact: "添加计划刻事件（到期刻 {dueTick}，+{delay}）",
  },
  "tileTick.dequeue": { text: "计划刻事件出队" },
  "tileTick.limit": { text: "达到计划刻执行上限（{completed}/{limit}）" },
  "update.enqueue": { text: "登记更新器条目：{entryKind}" },
  "tileTick.execute.begin": {
    text: "执行计划刻事件 @计划刻",
    closing: "执行计划刻事件结束",
    closingTree: "执行计划刻事件完成",
  },
  "tileTick.skip": {
    text: "跳过计划刻事件：方块类型不符",
    compact: "执行计划刻事件失败：方块类型不符",
  },
  "blockEvent.enqueue": { text: "添加方块事件（类型 {eventType}，数据 {data}）" },
  "blockEvent.duplicate": {
    text: "重复添加方块事件（类型 {eventType}，数据 {data}）",
    compact: "添加方块事件（类型 {eventType}，数据 {data}）失败：已在队列",
  },
  "blockEvent.dequeue": { text: "方块事件（类型 {eventType}，数据 {data}）出队" },
  "blockEvent.reject": {
    text: "拒绝添加方块事件（类型 {eventType}，数据 {data}）：仿真域外",
  },
  "blockEvent.skip": {
    text: "跳过方块事件（类型 {eventType}，数据 {data}）：方块类型不符",
    compact: "执行方块事件（类型 {eventType}，数据 {data}）失败：方块类型不符",
  },
  "blockEvent.execute.begin": {
    text: "执行方块事件（类型 {eventType}，数据 {data}） @方块事件",
    closing: "执行方块事件结束",
    closingTree: "执行方块事件完成",
    failedClosing: "执行方块事件结束：未处理（{reason}）",
    failedClosingTree: "执行方块事件完成：未处理（{reason}）",
    failedCompact: "执行失败：{reason}",
  },
  "nc.call": {
    text: "发出 NC 更新：目标 {pos}，来自 {source}",
    coreText: "发出 NC 更新：更新核 {pos}，来自 {source}",
    coreCompact: "发出 NC 更新：更新核 {pos}",
    noPos: "发出 NC 更新：来自 {source}",
    closing: "发出更新结束",
    closingTree: "NC 更新完成",
  },
  "nc.dispatch": {
    text: "派发 NC 更新",
    directionText: "派发 NC 更新：{directionFromCore}",
  },
  "nc.respond.begin": {
    text: "响应 NC 更新开始",
    tree: "响应 NC 更新",
    closing: "响应 NC 更新结束",
    closingTree: "响应 NC 更新完成",
  },
  "nc.drop": { text: "丢弃 NC 更新：目标在仿真域外" },
  "pp.call": {
    text: "发出 PP 更新：来自 {neighborLabel}",
    directText: "发出 PP 更新（直接调用）：来自 {neighborLabel}",
    closing: "",
    closingTree: "PP 更新完成",
  },
  "pp.respond.begin": {
    text: "响应 PP 更新开始：{callbackDirection}",
    tree: "响应 PP 更新：{callbackDirection}",
    closing: "响应 PP 更新结束：返回 {returned}",
    closingTree: "响应 PP 更新完成：返回 {returned}",
  },
  "pp.drop": { text: "丢弃 PP 更新：目标在仿真域外" },
  "world.write": {
    text: "状态改变：{changed}",
    unchanged: "状态未改变",
  },
  "world.comparatorOutput": {
    text: "输出能量等级改变：{before} → {after}",
    compact: "比较器输出 {before} → {after}",
  },
  "world.inventory": {
    text: "库存改变：槽位 {slot}，{before} → {after}",
    compact: "库存 槽{slot}：{before} → {after}",
  },
  dispense: { text: "发射：选中槽位 {slot}", empty: "发射：库存为空" },
  "ticker.register": {
    text: "登记方块实体刻：{list}",
    replacedText: "登记方块实体刻：{list}（替换）",
    compact: "活塞运动开始",
  },
  "ticker.remove": { text: "移除方块实体刻：{reason}" },
  "ticker.skip": { text: "跳过方块实体刻：方块状态无效" },
  "ticker.execute.begin": {
    text: "执行方块实体刻 @方块实体刻（进度 {progress}）",
    compact: "活塞到位",
    closing: "执行方块实体刻结束",
    closingTree: "执行方块实体刻完成",
    closingProgress: "执行方块实体刻结束（进度 {endProgress}）",
    closingProgressTree: "执行方块实体刻完成（进度 {endProgress}）",
  },
  "torch.burnout": { text: "记录红石火把烧毁" },
  noteParticle: { text: "发出音符粒子：note={note}" },
  "pp.group": { text: "发出 PP 更新：更新核 {pos}", closing: "PP 更新完成" },
  "update.direction": { text: "{direction}" },
  "update.run": { text: "[{directions}]" },
}

const EN: Record<TraceViewKey, TraceMessage> = {
  "action.begin": {
    text: "player action began: {actionId}",
    halfText: "player action began: {actionId} ({half})",
    closing: "player action ended",
    closingTree: "player action completed",
  },
  "tileTick.query": { text: "scheduled tick query: {query}={result}" },
  "tileTick.enqueue": {
    text: "scheduled tick added (due tick {dueTick}, delay {delay}, priority {priority})",
    compact: "scheduled tick added (due tick {dueTick}, +{delay})",
  },
  "tileTick.duplicate": {
    text: "scheduled tick added again (requested due tick {dueTick}, delay {delay}, priority {priority})",
    compact: "scheduled tick not added: already queued (requested due tick {dueTick})",
  },
  "tileTick.reject": {
    text: "scheduled tick rejected (due tick {dueTick}, delay {delay}, priority {priority}): outside the simulation",
    compact: "scheduled tick added (due tick {dueTick}, +{delay})",
  },
  "tileTick.dequeue": { text: "scheduled tick dequeued" },
  "tileTick.limit": { text: "scheduled tick limit reached ({completed}/{limit})" },
  "update.enqueue": { text: "updater entry registered: {entryKind}" },
  "tileTick.execute.begin": {
    text: "execute scheduled tick @scheduled-tick",
    closing: "scheduled tick execution ended",
    closingTree: "scheduled tick execution completed",
  },
  "tileTick.skip": {
    text: "scheduled tick skipped: block type mismatch",
    compact: "scheduled tick execution failed: block type mismatch",
  },
  "blockEvent.enqueue": { text: "block event added (type {eventType}, data {data})" },
  "blockEvent.duplicate": {
    text: "block event added again (type {eventType}, data {data})",
    compact: "block event not added: already queued (type {eventType}, data {data})",
  },
  "blockEvent.dequeue": { text: "block event dequeued (type {eventType}, data {data})" },
  "blockEvent.reject": {
    text: "block event rejected (type {eventType}, data {data}): outside the simulation",
  },
  "blockEvent.skip": {
    text: "block event skipped: block type mismatch (type {eventType}, data {data})",
    compact: "block event execution failed: block type mismatch (type {eventType}, data {data})",
  },
  "blockEvent.execute.begin": {
    text: "execute block event (type {eventType}, data {data}) @block-event",
    closing: "block event execution ended",
    closingTree: "block event execution completed",
    failedClosing: "block event execution ended: unhandled ({reason})",
    failedClosingTree: "block event execution completed: unhandled ({reason})",
    failedCompact: "execution failed: {reason}",
  },
  "nc.call": {
    text: "NC update sent: target {pos}, from {source}",
    coreText: "NC update sent: update core {pos}, from {source}",
    coreCompact: "NC update sent: update core {pos}",
    noPos: "NC update sent: from {source}",
    closing: "update sent",
    closingTree: "NC update completed",
  },
  "nc.dispatch": {
    text: "NC update dispatched",
    directionText: "NC update dispatched: {directionFromCore}",
  },
  "nc.respond.begin": {
    text: "NC update response started",
    tree: "NC update response",
    closing: "NC update response ended",
    closingTree: "NC update response completed",
  },
  "nc.drop": { text: "NC update dropped: target outside the simulation" },
  "pp.call": {
    text: "PP update sent: from {neighborLabel}",
    directText: "PP update sent (direct call): from {neighborLabel}",
    closing: "",
    closingTree: "PP update completed",
  },
  "pp.respond.begin": {
    text: "PP update response started: {callbackDirection}",
    tree: "PP update response: {callbackDirection}",
    closing: "PP update response ended: returned {returned}",
    closingTree: "PP update response completed: returned {returned}",
  },
  "pp.drop": { text: "PP update dropped: target outside the simulation" },
  "world.write": {
    text: "state changed: {changed}",
    unchanged: "state unchanged",
  },
  "world.comparatorOutput": {
    text: "output signal changed: {before} → {after}",
    compact: "comparator output {before} → {after}",
  },
  "world.inventory": {
    text: "inventory changed: slot {slot}, {before} → {after}",
    compact: "inventory slot {slot}: {before} → {after}",
  },
  dispense: { text: "dispensed: selected slot {slot}", empty: "dispensed: inventory empty" },
  "ticker.register": {
    text: "block entity tick registered: {list}",
    replacedText: "block entity tick registered: {list} (replaced)",
    compact: "piston motion started",
  },
  "ticker.remove": { text: "block entity tick removed: {reason}" },
  "ticker.skip": { text: "block entity tick skipped: invalid block state" },
  "ticker.execute.begin": {
    text: "execute block entity tick @block-entity-tick (progress {progress})",
    compact: "piston landed",
    closing: "block entity tick ended",
    closingTree: "block entity tick completed",
    closingProgress: "block entity tick ended (progress {endProgress})",
    closingProgressTree: "block entity tick completed (progress {endProgress})",
  },
  "torch.burnout": { text: "redstone torch burnout recorded" },
  noteParticle: { text: "note particle emitted: note={note}" },
  "pp.group": { text: "PP update sent: update core {pos}", closing: "PP update completed" },
  "update.direction": { text: "{direction}" },
  "update.run": { text: "[{directions}]" },
}

export const TRACE_MESSAGES: Record<TraceLang, Record<TraceViewKey, TraceMessage>> = {
  zh: ZH,
  en: EN,
}

export const TRACE_FRAGMENTS = {
  zh: {
    tick: "[游戏刻 {tick}]",
    playerHeader: " @玩家操作",
    actionHeader: " 玩家操作：{id}",
    actionLabel: " @ {label}",
    ineffective: " [无效]",
    originTick: "（来自刻 {tick} 的登记）",
    originCheckpoint: "（入口已有）",
    outside: "（目标在仿真域外）",
    changed: " → 改为 {changed}",
    colon: "：",
    active: "运行队列",
    pending: "待处理队列",
    stackEmpty: "空",
  },
  en: {
    tick: "[tick {tick}]",
    playerHeader: " @player action",
    actionHeader: " player action: {id}",
    actionLabel: " @ {label}",
    ineffective: " [ineffective]",
    originTick: " (registered at tick {tick})",
    originCheckpoint: " (from entry)",
    outside: " (target outside the simulation)",
    changed: " → changed to {changed}",
    colon: ":",
    active: "active queue",
    pending: "pending queue",
    stackEmpty: "empty",
  },
} as const

const DIRECTIONS: Record<TraceLang, Record<Dir, string>> = {
  zh: { west: "西", east: "东", north: "北", south: "南", up: "上", down: "下" },
  en: { west: "west", east: "east", north: "north", south: "south", up: "up", down: "down" },
}

const FAILURES: Record<TraceLang, Record<BlockEventFailure, string>> = {
  zh: {
    extend_unpowered: "活塞已失去信号，取消伸出",
    retract_powered: "活塞重新得电，取消收回",
    push_failed: "推动受阻或超出推动上限",
    missing_custom_sound: "缺少自定义音效",
    no_handler: "方块未处理此事件",
  },
  en: {
    extend_unpowered: "the piston lost its signal and cancelled extending",
    retract_powered: "the piston was powered again and cancelled retracting",
    push_failed: "the push was blocked or exceeded the limit",
    missing_custom_sound: "the custom sound is missing",
    no_handler: "the block does not handle this event",
  },
}

const TICKER_REASONS = {
  zh: { replaced: "替换", finish: "提前到位", landed: "到位" },
  en: { replaced: "replaced", finish: "finished early", landed: "landed" },
} as const

export function directionName(dir: Dir, lang: TraceLang): string {
  return DIRECTIONS[lang][dir]
}

export function failureName(reason: BlockEventFailure, lang: TraceLang): string {
  return FAILURES[lang][reason]
}

export function tickerReason(reason: "replaced" | "finish" | "landed", lang: TraceLang): string {
  return TICKER_REASONS[lang][reason]
}

export function stackText(stack: ItemStack | null, lang: TraceLang, compact: boolean): string {
  if (!stack) return TRACE_FRAGMENTS[lang].stackEmpty
  const space = compact ? "" : " "
  return `${stack.id}${space}×${stack.count}${stack.tag === null ? "" : ` ${stack.tag}`}`
}

export function blockNeighborLabel(
  state: State,
  pos: Pos,
  coordinates: { placementOffset?: Pos; worldOrigin?: Pos } = {},
): string {
  return blockLabel(state, pos, coordinates)
}

export function positionText(
  pos: Pos,
  coordinates: { placementOffset?: Pos; worldOrigin?: Pos } = {},
): string {
  return formatTracePosition(pos, coordinates)
}

export function sourceName(state: string): string {
  return traceBlockName(state)
}

const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g

export function placeholders(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((match) => match[1]!)
}

export function interpolate(
  template: string,
  values: Readonly<Record<string, string | number | boolean | null>>,
): string {
  return template.replaceAll(PLACEHOLDER, (_match, name: string) => {
    const value = values[name]
    return value === undefined || value === null ? "" : `${value}`
  })
}

/** Parameter names each message template may reference. */
export const TRACE_PARAM_KEYS: Record<TraceViewKey, readonly string[]> = {
  "action.begin": ["actionId", "half"],
  "tileTick.query": ["query", "result"],
  "tileTick.enqueue": ["dueTick", "delay", "priority"],
  "tileTick.duplicate": ["dueTick", "delay", "priority"],
  "tileTick.reject": ["dueTick", "delay", "priority"],
  "tileTick.dequeue": [],
  "tileTick.limit": ["completed", "limit"],
  "update.enqueue": ["entryKind"],
  "tileTick.execute.begin": [],
  "tileTick.skip": [],
  "blockEvent.enqueue": ["eventType", "data"],
  "blockEvent.duplicate": ["eventType", "data"],
  "blockEvent.dequeue": ["eventType", "data"],
  "blockEvent.reject": ["eventType", "data"],
  "blockEvent.skip": ["eventType", "data"],
  "blockEvent.execute.begin": ["eventType", "data", "reason"],
  "nc.call": ["pos", "source"],
  "nc.dispatch": ["directionFromCore"],
  "nc.respond.begin": [],
  "nc.drop": [],
  "pp.call": [],
  "pp.respond.begin": ["callbackDirection", "returned"],
  "pp.drop": [],
  "world.write": ["changed"],
  "world.comparatorOutput": ["before", "after"],
  "world.inventory": ["slot", "before", "after"],
  dispense: ["slot"],
  "ticker.register": ["list"],
  "ticker.remove": ["reason"],
  "ticker.skip": [],
  "ticker.execute.begin": ["progress", "endProgress"],
  "torch.burnout": [],
  noteParticle: ["note"],
  "pp.group": ["pos"],
  "update.direction": ["direction"],
  "update.run": ["directions"],
}

/** Parameters consumed by the renderer rather than a template placeholder. */
export const TRACE_RENDERER_PARAMS: Record<TraceViewKey, readonly string[]> = {
  "action.begin": ["origin"],
  "tileTick.query": ["origin"],
  "tileTick.enqueue": ["origin"],
  "tileTick.duplicate": ["origin"],
  "tileTick.reject": ["origin"],
  "tileTick.dequeue": ["origin"],
  "tileTick.limit": ["origin"],
  "update.enqueue": ["origin"],
  "tileTick.execute.begin": ["origin", "endProgress"],
  "tileTick.skip": ["origin"],
  "blockEvent.enqueue": ["origin"],
  "blockEvent.duplicate": ["origin"],
  "blockEvent.dequeue": ["origin"],
  "blockEvent.reject": ["origin"],
  "blockEvent.skip": ["origin"],
  "blockEvent.execute.begin": ["origin", "handled", "reason"],
  "nc.call": ["origin", "core", "from"],
  "nc.dispatch": ["origin"],
  "nc.respond.begin": ["origin"],
  "nc.drop": ["origin"],
  "pp.call": ["origin", "neighborPos", "neighborState", "neighborLabel", "changed", "mode"],
  "pp.respond.begin": ["origin"],
  "pp.drop": ["origin", "mode", "neighborPos", "neighborState"],
  "world.write": ["origin", "player", "before", "after"],
  "world.comparatorOutput": ["origin"],
  "world.inventory": ["origin"],
  dispense: ["origin"],
  "ticker.register": ["origin", "replaced"],
  "ticker.remove": ["origin"],
  "ticker.skip": ["origin"],
  "ticker.execute.begin": ["origin"],
  "torch.burnout": ["origin"],
  noteParticle: ["origin"],
  "pp.group": [],
  "update.direction": ["changed", "outside"],
  "update.run": [],
}

function valueText(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  if (Array.isArray(value)) {
    if (value.length === 3 && value.every((part) => typeof part === "number")) {
      return formatTracePosition(value as Pos)
    }
    return value.join(", ")
  }
  return undefined
}

/** Renders a node's detail text, for consumers that own their own layout. */
export function translate(
  node: { key: TraceViewKey; params: Readonly<Record<string, unknown>> },
  lang: TraceLang,
  params: Readonly<Record<string, string | number | boolean | null>> = {},
): string {
  const message = TRACE_MESSAGES[lang][node.key]
  const values: Record<string, string | number | boolean | null> = {}
  for (const [name, value] of Object.entries(node.params)) {
    const text = valueText(value)
    if (text !== undefined && !Array.isArray(value)) values[name] = text
  }
  const data = node.params as Record<string, unknown>
  if (node.key === "nc.call" && typeof data.source === "string") {
    values.source = traceBlockName(data.source)
  }
  if (node.key === "pp.call" && Array.isArray(data.neighborPos)) {
    values.neighborLabel = blockLabel(
      (data.neighborState as State | undefined) ?? null,
      data.neighborPos as Pos,
    )
  }
  if (node.key === "ticker.register" && (data.list === "active" || data.list === "pending")) {
    values.list = TRACE_FRAGMENTS[lang][data.list]
  }
  if (
    node.key === "ticker.remove" &&
    (data.reason === "replaced" || data.reason === "finish" || data.reason === "landed")
  ) {
    values.reason = tickerReason(data.reason, lang)
  }
  if (typeof data.reason === "string" && Object.hasOwn(FAILURES[lang], data.reason)) {
    values.reason = FAILURES[lang][data.reason as BlockEventFailure]
  }
  if (node.key === "world.inventory") {
    values.before = stackText((data.before as ItemStack | null) ?? null, lang, false)
    values.after = stackText((data.after as ItemStack | null) ?? null, lang, false)
  }
  if (node.key === "pp.group" && Array.isArray(data.pos)) {
    values.pos = formatTracePosition(data.pos as Pos)
  }
  if (node.key === "update.direction" && typeof data.direction === "string") {
    values.direction = directionName(data.direction as Dir, lang)
  }
  if (node.key === "update.run" && Array.isArray(data.directions)) {
    values.directions = (data.directions as Dir[]).map((dir) => directionName(dir, lang)).join(", ")
  }
  Object.assign(values, params)
  if (node.key === "world.write" && values.changed === "") return message.unchanged ?? ""
  const core = node.key === "nc.call" && data.core === true
  const template = core ? (message.coreText ?? message.text) : message.text
  return interpolate(template, values)
}

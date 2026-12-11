import { blockLabel, formatTracePosition, traceBlockName, type TraceCoordinates } from "./trace"
import type {
  EventOrigin,
  NodeBase,
  TraceParamsMap,
  TraceViewKey,
  TraceViewNode,
} from "./trace-view"
import type { BlockEventFailure, Dir, Fluid, ItemStack, Progress, State } from "./types"

export type Lang = "zh" | "en"
export type RenderContext = TraceCoordinates & {
  lang: Lang
  mode: "compact" | "full"
  style: "tree" | "indent"
  indexedLabels: boolean
}

export type Catalog = {
  readonly nodes: {
    readonly [K in TraceViewKey]: (
      params: TraceParamsMap[K],
      node: NodeBase,
      ctx: RenderContext,
    ) => string
  }
  readonly fragments: Readonly<{
    unknownBlock: string
    scheduledQueue: string
    label: typeof displayLabel
    tick: (tick: number) => string
    playerHeader: string
    actionHeader: (id: string, label: string | null) => string
    ineffective: string
    origin: typeof originText
    originTick: (tick: number) => string
    originCheckpoint: string
    outside: string
    changed: (diff: string) => string
    colon: string
    active: string
    pending: string
    stackEmpty: string
    directions: Readonly<Record<Dir, string>>
    failures: Readonly<Record<BlockEventFailure, string>>
    tickerReasons: Readonly<Record<TraceParamsMap["ticker.remove"]["reason"], string>>
    actionClosing: (tree: boolean) => string
    botClosing: (tree: boolean, bot: string) => string
    tileTickClosing: (tree: boolean) => string
    fluidTickClosing: (tree: boolean) => string
    blockEventClosing: (tree: boolean, reason?: BlockEventFailure) => string
    blockEventFailed: (reason: BlockEventFailure) => string
    ncClosing: (tree: boolean) => string
    ncRespondClosing: (tree: boolean) => string
    ppClosing: string
    ppRespondClosing: (tree: boolean, returned: State | undefined) => string
    tickerClosing: (tree: boolean, progress?: Progress) => string
  }>
}

const transferZh = { push: "漏斗输出 →", pull: "漏斗吸入 ←", insert: "投掷器送入 →" }
const transferEn = {
  push: "Hopper pushes to",
  pull: "Hopper pulls from",
  insert: "Dropper inserts into",
}
const fluidZh: Record<Fluid, string> = {
  "minecraft:water": "水",
  "minecraft:flowing_water": "流动水",
}
const fluidEn: Record<Fluid, string> = {
  "minecraft:water": "water",
  "minecraft:flowing_water": "flowing water",
}
const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 2 })

export const ZH: Catalog = {
  nodes: {
    "action.begin": ({ actionId, half }) => `玩家操作开始：${actionId}${half ? ` (${half})` : ""}`,
    "bot.use.begin": ({ bot, state }) => `假人 ${bot} 放置 ${state}`,
    "tileTick.query": ({ query, result }) => `查询计划刻事件：${query}=${result}`,
    "tileTick.enqueue": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `添加计划刻事件（到期刻 ${dueTick}，+${delay}）`
        : `添加计划刻事件（到期刻 ${dueTick}，延迟 ${delay}，优先级 ${priority}）`,
    "tileTick.duplicate": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `添加计划刻事件失败：已在队列（请求到期刻 ${dueTick}）`
        : `重复添加计划刻事件（请求到期刻 ${dueTick}，延迟 ${delay}，优先级 ${priority}）`,
    "tileTick.reject": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `添加计划刻事件（到期刻 ${dueTick}，+${delay}）`
        : `拒绝添加计划刻事件（到期刻 ${dueTick}，延迟 ${delay}，优先级 ${priority}）：仿真域外`,
    "tileTick.dequeue": () => "计划刻事件出队",
    "tileTick.limit": ({ completed, limit }) => `达到计划刻执行上限（${completed}/${limit}）`,
    "update.enqueue": ({ entryKind }) => `登记更新器条目：${entryKind}`,
    "tileTick.execute.begin": () => "执行计划刻事件 @计划刻",
    "tileTick.skip": (_, __, { mode }) =>
      mode === "compact" ? "执行计划刻事件失败：方块类型不符" : "跳过计划刻事件：方块类型不符",
    "tileTick.cut": ({ dueTick }) => `保持按下：不再执行弹起的计划刻（到期刻 ${dueTick}）`,
    "fluidTick.enqueue": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `添加流体计划刻事件（${fluidZh[fluid]}，到期刻 ${dueTick}，+${delay}）`
        : `添加流体计划刻事件（${fluidZh[fluid]}，到期刻 ${dueTick}，延迟 ${delay}）`,
    "fluidTick.duplicate": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `添加流体计划刻事件失败：已在队列（${fluidZh[fluid]}，请求到期刻 ${dueTick}）`
        : `重复添加流体计划刻事件（${fluidZh[fluid]}，请求到期刻 ${dueTick}，延迟 ${delay}）`,
    "fluidTick.reject": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `添加流体计划刻事件（${fluidZh[fluid]}，到期刻 ${dueTick}，+${delay}）`
        : `拒绝添加流体计划刻事件（${fluidZh[fluid]}，到期刻 ${dueTick}，延迟 ${delay}）：仿真域外`,
    "fluidTick.dequeue": ({ fluid }) => `流体计划刻事件出队（${fluidZh[fluid]}）`,
    "fluidTick.limit": ({ completed, limit }) => `达到流体计划刻执行上限（${completed}/${limit}）`,
    "fluidTick.execute.begin": ({ fluid }) => `执行流体计划刻事件（${fluidZh[fluid]}） @流体计划刻`,
    "fluidTick.skip": ({ fluid }, _, { mode }) =>
      mode === "compact"
        ? `执行流体计划刻事件失败：流体类型不符（${fluidZh[fluid]}）`
        : `跳过流体计划刻事件：流体类型不符（${fluidZh[fluid]}）`,
    "blockEvent.enqueue": ({ eventType, data }) =>
      `添加方块事件（类型 ${eventType}，数据 ${data}）`,
    "blockEvent.duplicate": ({ eventType, data }, _, { mode }) =>
      mode === "compact"
        ? `添加方块事件（类型 ${eventType}，数据 ${data}）失败：已在队列`
        : `重复添加方块事件（类型 ${eventType}，数据 ${data}）`,
    "blockEvent.dequeue": ({ eventType, data }) =>
      `方块事件（类型 ${eventType}，数据 ${data}）出队`,
    "blockEvent.reject": ({ eventType, data }) =>
      `拒绝添加方块事件（类型 ${eventType}，数据 ${data}）：仿真域外`,
    "blockEvent.skip": ({ eventType, data }, _, { mode }) =>
      mode === "compact"
        ? `执行方块事件（类型 ${eventType}，数据 ${data}）失败：方块类型不符`
        : `跳过方块事件（类型 ${eventType}，数据 ${data}）：方块类型不符`,
    "blockEvent.execute.begin": ({ eventType, data }) =>
      `执行方块事件（类型 ${eventType}，数据 ${data}） @方块事件`,
    "nc.call": ({ pos, source, core }, _, ctx) => {
      if (!pos) return `发出 NC 更新：来自 ${traceBlockName(source)}`
      const where = core ? "更新核" : "目标"
      const from = core && ctx.mode === "compact" ? "" : `，来自 ${traceBlockName(source)}`
      return `发出 NC 更新：${where} ${formatTracePosition(pos, ctx)}${from}`
    },
    "nc.dispatch": ({ directionFromCore }) =>
      `派发 NC 更新${directionFromCore ? `：${directionFromCore}` : ""}`,
    "nc.respond.begin": (_, __, { style }) =>
      style === "tree" ? "响应 NC 更新" : "响应 NC 更新开始",
    "nc.drop": () => "丢弃 NC 更新：目标在仿真域外",
    "pp.call": ({ mode, neighborState, neighborPos, changed }, _, ctx) =>
      `发出 PP 更新${mode === "direct" ? "（直接调用）" : ""}：来自 ${blockLabel(neighborState, neighborPos, ctx)}${ctx.mode === "compact" && changed ? ZH.fragments.changed(changed) : ""}`,
    "pp.respond.begin": ({ callbackDirection }, _, { style }) =>
      `响应 PP 更新${style === "tree" ? "" : "开始"}：${callbackDirection}`,
    "pp.drop": () => "丢弃 PP 更新：目标在仿真域外",
    "world.write": ({ changed, player }, _, { mode }) =>
      `${changed ? `状态改变：${changed}` : "状态未改变"}${mode === "full" && player ? ZH.fragments.playerHeader : ""}`,
    "world.comparatorOutput": ({ before, after }, _, { mode }) =>
      `${mode === "compact" ? "比较器输出 " : "输出能量等级改变："}${before} → ${after}`,
    "world.inventory": ({ slot, before, after }, _, { mode }) =>
      `${mode === "compact" ? `库存 槽${slot}：` : `库存改变：槽位 ${slot}，`}${stackText(before, ZH, mode)} → ${stackText(after, ZH, mode)}`,
    dispense: ({ slot }) => (slot < 0 ? "发射：库存为空" : `发射：选中槽位 ${slot}`),
    "ticker.register": ({ list, replaced }, _, { mode }) =>
      mode === "compact"
        ? "活塞运动开始"
        : `登记方块实体刻：${ZH.fragments[list]}${replaced ? "（替换）" : ""}`,
    "ticker.remove": ({ reason }) => `移除方块实体刻：${ZH.fragments.tickerReasons[reason]}`,
    "ticker.skip": () => "跳过方块实体刻：方块状态无效",
    "ticker.execute.begin": ({ progress }, _, { mode }) =>
      progress === null
        ? "方块实体刻"
        : mode === "compact"
          ? "活塞到位"
          : `执行方块实体刻 @方块实体刻（进度 ${progress}）`,
    "torch.burnout": () => "记录红石火把烧毁",
    "transfer.begin": ({ mode, moved }, node, ctx) => {
      const item = moved ? `转移 ${stackText(moved, ZH, ctx.mode)}` : "未转移"
      return `${transferZh[mode]} ${displayLabel(node, ctx)}：${item}`
    },
    "explosion.begin": ({ at, power }, _, ctx) =>
      `爆炸 ${formatTracePosition(at, ctx)}（威力 ${power}）`,
    "entity.spawn": ({ entityKind, item }, _, { mode }) =>
      `生成实体：${item ? stackText(item, ZH, mode) : entityKind}`,
    "entity.remove": () => "移除实体",
    "entity.merge": ({ count }) => `合并物品实体：转移 ${count} 个物品`,
    "random.pick": ({ site, outcome, probability }) => {
      if (site === "entityInventory") return `随机选择实体库存（${percent.format(probability)}）`
      if (site === "loot") return `掉落物（${percent.format(probability)}）`
      const result = outcome === 1 ? "成功" : "失败"
      const text =
        site === "dispenseSlot"
          ? "随机选择槽位"
          : `${site === "composter" ? "堆肥" : "骨粉催熟"}${result}`
      return `${text}（${percent.format(probability)}）`
    },
    "random.sample": ({ site, sample, samples }) =>
      `${{ tree: "树形抽样", dispenseItem: "发射物品抽样", pushOut: "推出方块抽样", tntPrime: "TNT 点燃方向", drop: "掉落位置", explosion: "爆炸" }[site]} ${sample + 1}/${samples}`,
    "random.seed": ({ seed, seeds }) => `随机种子 ${seed + 1}/${seeds}`,
    "randomTick.begin": () => "随机刻",
    "counter.add": ({ color, item }) =>
      `计数器（${color}）+${item.count} ${item.id.replace(/^minecraft:/, "")}`,
    noteParticle: ({ note }) => `发出音符粒子：note=${note}`,
    "pp.group": ({ pos }, _, ctx) => `发出 PP 更新：更新核 ${formatTracePosition(pos, ctx)}`,
    "update.direction": directionText,
    "update.run": runText,
  },
  fragments: {
    unknownBlock: "方块",
    scheduledQueue: "计划刻队列",
    label: displayLabel,
    tick: (tick) => `[游戏刻 ${tick}]`,
    playerHeader: " @玩家操作",
    actionHeader: (id, label) => ` 玩家操作：${id}${label ? ` @ ${label}` : ""}`,
    ineffective: " [无效]",
    origin: originText,
    originTick: (tick) => `（来自刻 ${tick} 的登记）`,
    originCheckpoint: "（入口已有）",
    outside: "（目标在仿真域外）",
    changed: (diff) => ` → 改为 ${diff}`,
    colon: "：",
    active: "运行队列",
    pending: "待处理队列",
    stackEmpty: "空",
    directions: { west: "西", east: "东", north: "北", south: "南", up: "上", down: "下" },
    failures: {
      extend_unpowered: "活塞已失去信号，取消伸出",
      retract_powered: "活塞重新得电，取消收回",
      push_failed: "推动受阻或超出推动上限",
      missing_custom_sound: "缺少自定义音效",
      no_handler: "方块未处理此事件",
    },
    tickerReasons: { replaced: "替换", finish: "提前到位", landed: "到位" },
    actionClosing: (tree) => `玩家操作${tree ? "完成" : "结束"}`,
    botClosing: (tree, bot) => `假人 ${bot} 放置${tree ? "完成" : "结束"}`,
    tileTickClosing: (tree) => `执行计划刻事件${tree ? "完成" : "结束"}`,
    fluidTickClosing: (tree) => `执行流体计划刻事件${tree ? "完成" : "结束"}`,
    blockEventClosing: (tree, reason) =>
      `执行方块事件${tree ? "完成" : "结束"}${reason ? `：未处理（${ZH.fragments.failures[reason]}）` : ""}`,
    blockEventFailed: (reason) => `执行失败：${ZH.fragments.failures[reason]}`,
    ncClosing: (tree) => (tree ? "NC 更新完成" : "发出更新结束"),
    ncRespondClosing: (tree) => `响应 NC 更新${tree ? "完成" : "结束"}`,
    ppClosing: "PP 更新完成",
    ppRespondClosing: (tree, returned) =>
      `响应 PP 更新${tree ? "完成" : "结束"}：返回 ${returned ?? "minecraft:air"}`,
    tickerClosing: (tree, progress) =>
      `执行方块实体刻${tree ? "完成" : "结束"}${progress === undefined ? "" : `（进度 ${progress}）`}`,
  },
}

export const EN: Catalog = {
  nodes: {
    "action.begin": ({ actionId, half }) =>
      `player action began: ${actionId}${half ? ` (${half})` : ""}`,
    "bot.use.begin": ({ bot, state }) => `bot ${bot} places ${state}`,
    "tileTick.query": ({ query, result }) => `scheduled tick query: ${query}=${result}`,
    "tileTick.enqueue": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `scheduled tick added (due tick ${dueTick}, +${delay})`
        : `scheduled tick added (due tick ${dueTick}, delay ${delay}, priority ${priority})`,
    "tileTick.duplicate": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `scheduled tick not added: already queued (requested due tick ${dueTick})`
        : `scheduled tick added again (requested due tick ${dueTick}, delay ${delay}, priority ${priority})`,
    "tileTick.reject": ({ dueTick, delay, priority }, _, { mode }) =>
      mode === "compact"
        ? `scheduled tick added (due tick ${dueTick}, +${delay})`
        : `scheduled tick rejected (due tick ${dueTick}, delay ${delay}, priority ${priority}): outside the simulation`,
    "tileTick.dequeue": () => "scheduled tick dequeued",
    "tileTick.limit": ({ completed, limit }) =>
      `scheduled tick limit reached (${completed}/${limit})`,
    "update.enqueue": ({ entryKind }) => `updater entry registered: ${entryKind}`,
    "tileTick.execute.begin": () => "execute scheduled tick @scheduled-tick",
    "tileTick.skip": (_, __, { mode }) =>
      mode === "compact"
        ? "scheduled tick execution failed: block type mismatch"
        : "scheduled tick skipped: block type mismatch",
    "tileTick.cut": ({ dueTick }) => `held down: release scheduled tick (due ${dueTick}) cut`,
    "fluidTick.enqueue": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `fluid tick added (${fluidEn[fluid]}, due tick ${dueTick}, +${delay})`
        : `fluid tick added (${fluidEn[fluid]}, due tick ${dueTick}, delay ${delay})`,
    "fluidTick.duplicate": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `fluid tick not added: already queued (${fluidEn[fluid]}, requested due tick ${dueTick})`
        : `fluid tick added again (${fluidEn[fluid]}, requested due tick ${dueTick}, delay ${delay})`,
    "fluidTick.reject": ({ fluid, dueTick, delay }, _, { mode }) =>
      mode === "compact"
        ? `fluid tick added (${fluidEn[fluid]}, due tick ${dueTick}, +${delay})`
        : `fluid tick rejected (${fluidEn[fluid]}, due tick ${dueTick}, delay ${delay}): outside the simulation`,
    "fluidTick.dequeue": ({ fluid }) => `fluid tick dequeued (${fluidEn[fluid]})`,
    "fluidTick.limit": ({ completed, limit }) => `fluid tick limit reached (${completed}/${limit})`,
    "fluidTick.execute.begin": ({ fluid }) => `execute fluid tick (${fluidEn[fluid]}) @fluid-tick`,
    "fluidTick.skip": ({ fluid }, _, { mode }) =>
      mode === "compact"
        ? `fluid tick execution failed: fluid type mismatch (${fluidEn[fluid]})`
        : `fluid tick skipped: fluid type mismatch (${fluidEn[fluid]})`,
    "blockEvent.enqueue": ({ eventType, data }) =>
      `block event added (type ${eventType}, data ${data})`,
    "blockEvent.duplicate": ({ eventType, data }, _, { mode }) =>
      mode === "compact"
        ? `block event not added: already queued (type ${eventType}, data ${data})`
        : `block event added again (type ${eventType}, data ${data})`,
    "blockEvent.dequeue": ({ eventType, data }) =>
      `block event dequeued (type ${eventType}, data ${data})`,
    "blockEvent.reject": ({ eventType, data }) =>
      `block event rejected (type ${eventType}, data ${data}): outside the simulation`,
    "blockEvent.skip": ({ eventType, data }, _, { mode }) =>
      mode === "compact"
        ? `block event execution failed: block type mismatch (type ${eventType}, data ${data})`
        : `block event skipped: block type mismatch (type ${eventType}, data ${data})`,
    "blockEvent.execute.begin": ({ eventType, data }) =>
      `execute block event (type ${eventType}, data ${data}) @block-event`,
    "nc.call": ({ pos, source, core }, _, ctx) => {
      if (!pos) return `NC update sent: from ${traceBlockName(source)}`
      const where = core ? "update core" : "target"
      const from = core && ctx.mode === "compact" ? "" : `, from ${traceBlockName(source)}`
      return `NC update sent: ${where} ${formatTracePosition(pos, ctx)}${from}`
    },
    "nc.dispatch": ({ directionFromCore }) =>
      `NC update dispatched${directionFromCore ? `: ${directionFromCore}` : ""}`,
    "nc.respond.begin": (_, __, { style }) =>
      style === "tree" ? "NC update response" : "NC update response started",
    "nc.drop": () => "NC update dropped: target outside the simulation",
    "pp.call": ({ mode, neighborState, neighborPos, changed }, _, ctx) =>
      `PP update sent${mode === "direct" ? " (direct call)" : ""}: from ${blockLabel(neighborState, neighborPos, ctx)}${ctx.mode === "compact" && changed ? EN.fragments.changed(changed) : ""}`,
    "pp.respond.begin": ({ callbackDirection }, _, { style }) =>
      `PP update response${style === "tree" ? "" : " started"}: ${callbackDirection}`,
    "pp.drop": () => "PP update dropped: target outside the simulation",
    "world.write": ({ changed, player }, _, { mode }) =>
      `${changed ? `state changed: ${changed}` : "state unchanged"}${mode === "full" && player ? EN.fragments.playerHeader : ""}`,
    "world.comparatorOutput": ({ before, after }, _, { mode }) =>
      `${mode === "compact" ? "comparator output " : "output signal changed: "}${before} → ${after}`,
    "world.inventory": ({ slot, before, after }, _, { mode }) =>
      `${mode === "compact" ? `inventory slot ${slot}: ` : `inventory changed: slot ${slot}, `}${stackText(before, EN, mode)} → ${stackText(after, EN, mode)}`,
    dispense: ({ slot }) =>
      slot < 0 ? "dispensed: inventory empty" : `dispensed: selected slot ${slot}`,
    "ticker.register": ({ list, replaced }, _, { mode }) =>
      mode === "compact"
        ? "piston motion started"
        : `block entity tick registered: ${EN.fragments[list]}${replaced ? " (replaced)" : ""}`,
    "ticker.remove": ({ reason }) =>
      `block entity tick removed: ${EN.fragments.tickerReasons[reason]}`,
    "ticker.skip": () => "block entity tick skipped: invalid block state",
    "ticker.execute.begin": ({ progress }, _, { mode }) =>
      progress === null
        ? "Block entity tick"
        : mode === "compact"
          ? "piston landed"
          : `execute block entity tick @block-entity-tick (progress ${progress})`,
    "torch.burnout": () => "redstone torch burnout recorded",
    "transfer.begin": ({ mode, moved }, node, ctx) => {
      const item = moved ? `Moved ${stackText(moved, EN, ctx.mode)}` : "Nothing moved"
      return `${transferEn[mode]} ${displayLabel(node, ctx)}: ${item}`
    },
    "explosion.begin": ({ at, power }, _, ctx) =>
      `Explosion ${formatTracePosition(at, ctx)} (power ${power})`,
    "entity.spawn": ({ entityKind, item }, _, { mode }) =>
      `Entity spawned: ${item ? stackText(item, EN, mode) : entityKind}`,
    "entity.remove": () => "Entity removed",
    "entity.merge": ({ count }) => `Item entities merged: moved ${count} items`,
    "random.pick": ({ site, outcome, probability }) => {
      if (site === "entityInventory") {
        return `Random entity inventory (${percent.format(probability)})`
      }
      if (site === "loot") return `Block loot (${percent.format(probability)})`
      const result = outcome === 1 ? "succeeds" : "fails"
      const text =
        site === "dispenseSlot"
          ? "Random slot"
          : `${site === "composter" ? "Composting" : "Bone meal"} ${result}`
      return `${text} (${percent.format(probability)})`
    },
    "random.sample": ({ site, sample, samples }) =>
      `${{ tree: "Tree shape sample", dispenseItem: "Dispensed item sample", pushOut: "Block escape sample", tntPrime: "TNT launch", drop: "Drop position", explosion: "Explosion" }[site]} ${sample + 1}/${samples}`,
    "random.seed": ({ seed, seeds }) => `Random seed ${seed + 1}/${seeds}`,
    "randomTick.begin": () => "Random tick",
    "counter.add": ({ color, item }) =>
      `Counter (${color}) +${item.count} ${item.id.replace(/^minecraft:/, "")}`,
    noteParticle: ({ note }) => `note particle emitted: note=${note}`,
    "pp.group": ({ pos }, _, ctx) => `PP update sent: update core ${formatTracePosition(pos, ctx)}`,
    "update.direction": directionText,
    "update.run": runText,
  },
  fragments: {
    unknownBlock: "Block",
    scheduledQueue: "Scheduled queue",
    label: displayLabel,
    tick: (tick) => `[tick ${tick}]`,
    playerHeader: " @player action",
    actionHeader: (id, label) => ` player action: ${id}${label ? ` @ ${label}` : ""}`,
    ineffective: " [ineffective]",
    origin: originText,
    originTick: (tick) => ` (registered at tick ${tick})`,
    originCheckpoint: " (from entry)",
    outside: " (target outside the simulation)",
    changed: (diff) => ` → changed to ${diff}`,
    colon: ":",
    active: "active queue",
    pending: "pending queue",
    stackEmpty: "empty",
    directions: {
      west: "west",
      east: "east",
      north: "north",
      south: "south",
      up: "up",
      down: "down",
    },
    failures: {
      extend_unpowered: "the piston lost its signal and cancelled extending",
      retract_powered: "the piston was powered again and cancelled retracting",
      push_failed: "the push was blocked or exceeded the limit",
      missing_custom_sound: "the custom sound is missing",
      no_handler: "the block does not handle this event",
    },
    tickerReasons: { replaced: "replaced", finish: "finished early", landed: "landed" },
    actionClosing: (tree) => `player action ${tree ? "completed" : "ended"}`,
    botClosing: (tree, bot) => `bot ${bot} placement ${tree ? "completed" : "ended"}`,
    tileTickClosing: (tree) => `scheduled tick execution ${tree ? "completed" : "ended"}`,
    fluidTickClosing: (tree) => `fluid tick execution ${tree ? "completed" : "ended"}`,
    blockEventClosing: (tree, reason) =>
      `block event execution ${tree ? "completed" : "ended"}${reason ? `: unhandled (${EN.fragments.failures[reason]})` : ""}`,
    blockEventFailed: (reason) => `execution failed: ${EN.fragments.failures[reason]}`,
    ncClosing: (tree) => (tree ? "NC update completed" : "update sent"),
    ncRespondClosing: (tree) => `NC update response ${tree ? "completed" : "ended"}`,
    ppClosing: "PP update completed",
    ppRespondClosing: (tree, returned) =>
      `PP update response ${tree ? "completed" : "ended"}: returned ${returned ?? "minecraft:air"}`,
    tickerClosing: (tree, progress) =>
      `block entity tick ${tree ? "completed" : "ended"}${progress === undefined ? "" : ` (progress ${progress})`}`,
  },
}

function stackText(stack: ItemStack | null, catalog: Catalog, mode: RenderContext["mode"]): string {
  if (!stack) return catalog.fragments.stackEmpty
  const space = mode === "compact" ? "" : " "
  return `${stack.id}${space}×${stack.count}${stack.tag === null ? "" : ` ${stack.tag}`}`
}

function displayLabel(
  node: Pick<NodeBase, "block" | "label" | "indexedLabel">,
  ctx: RenderContext,
): string | null {
  if ("key" in node && (node.key === "random.seed" || node.key === "explosion.begin")) return null
  if (ctx.indexedLabels && node.indexedLabel !== undefined) return node.indexedLabel
  if (node.label !== null) return node.label
  const { unknownBlock, scheduledQueue } = (ctx.lang === "zh" ? ZH : EN).fragments
  return node.block ? `${unknownBlock} ${formatTracePosition(node.block.pos, ctx)}` : scheduledQueue
}

function originText(origin: EventOrigin | undefined, { lang, mode }: RenderContext): string {
  if (mode === "compact" || origin === undefined) return ""
  const { originCheckpoint, originTick } = (lang === "zh" ? ZH : EN).fragments
  return origin === "checkpoint" ? originCheckpoint : originTick(origin[0])
}

function directionText(
  params: TraceParamsMap["update.direction"],
  node: NodeBase,
  ctx: RenderContext,
): string {
  const { directions, outside, changed } = (ctx.lang === "zh" ? ZH : EN).fragments
  const suffix = ctx.mode === "full" && params.outside ? outside : ""
  const diff = ctx.mode === "compact" && params.changed ? changed(params.changed) : ""
  return `${directions[params.direction]}${suffix} → ${displayLabel(node, ctx)}${diff}`
}

function runText(
  { directions }: TraceParamsMap["update.run"],
  _: NodeBase,
  { lang }: RenderContext,
): string {
  const names = (lang === "zh" ? ZH : EN).fragments.directions
  return `[${directions.map((dir) => names[dir]).join(", ")}]`
}

/** Renders a node without its layout prefix or completion line. */
export function renderNode(node: TraceViewNode, ctx: RenderContext): string
export function renderNode<K extends TraceViewKey>(
  node: { [P in K]: { key: P; params: TraceParamsMap[P] } & NodeBase }[K],
  ctx: RenderContext,
): string {
  const { nodes } = ctx.lang === "zh" ? ZH : EN
  const { key, params } = node
  return (
    nodes[key](params, node, ctx) + originText("origin" in params ? params.origin : undefined, ctx)
  )
}

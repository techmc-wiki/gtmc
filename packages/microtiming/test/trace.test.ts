import { describe, expect, it } from "vite-plus/test"

import {
  blockLabel,
  buildSteps,
  buildTrace,
  buildTraceView,
  formatTraceJsonl,
  formatTraceText,
  projectView,
  type Core,
  type EventBase,
  type Pos,
  type TraceEvent,
  type TraceEventBody,
  type TraceFrame,
  type TraceTextOptions,
  type TraceViewOptions,
} from "../src/wire"

function fullText(
  frames: readonly TraceFrame[],
  options: TraceTextOptions & TraceViewOptions = {},
) {
  return formatTraceText(buildTraceView(frames, { baseTick: options.baseTick }), {
    ...options,
    mode: "full",
  })
}

const pos: Pos = [2, 3, 4]
const comparator = "minecraft:comparator"
const item = { pos, block: comparator, triggerTick: 1, priority: 0, subTickOrder: 0 } as const
const nc = {
  sourceBlock: "minecraft:observer",
  updateCore: null,
  neighborPos: pos,
  callSite: "other",
} as const
const ncDelivery = { ...nc, directionFromCore: null }
const pp = {
  mode: "queued",
  updateCore: null,
  neighborPos: pos,
  neighborState: null,
  directionFromCore: null,
  callbackDirection: "north",
  flags: 2,
  updateDepth: 10,
} as const
const entry = { parentEntryId: null, directionFrame: null, updateCore: null, targets: [pos] }

function log(tick = 0) {
  const rows: TraceEvent[] = []
  const add = (body: TraceEventBody, links: Partial<EventBase> = {}) => {
    const seq = rows.length
    rows.push({
      tick,
      seq,
      phase: tick ? "blockTicks.run" : "between_ticks",
      parent: null,
      updateEntryId: null,
      fromEventId: null,
      sourcePos: null,
      targetPos: pos,
      ...links,
      ...body,
    })
  }
  return { rows, add }
}

function trace(entryFrame: TraceEvent[], ...frames: TraceEvent[][]) {
  const core: Core = {
    entryFrame: { delta: [], writes: [], effects: [] },
    frames: frames.map(() => ({ delta: [], writes: [], effects: [] })),
  }
  return buildTrace(core, { entryFrame, frames })
}

describe("interaction trace", () => {
  it("uses registry type and blueprint or world coordinates in labels", () => {
    const state = "minecraft:note_block[instrument=harp,note=4]"
    expect(blockLabel(state, pos, { placementOffset: [2, 1, 3] })).toBe("NoteBlock (0,2,1)")
    expect(blockLabel(state, pos, { placementOffset: [2, 1, 3], worldOrigin: [20, 60, -40] })).toBe(
      "NoteBlock (20,62,-39)",
    )
  })

  it("keeps entity effects in compact and full traces", () => {
    const { rows, add } = log(1)
    add({
      kind: "entity.spawn",
      entityKind: "item",
      item: { id: "minecraft:stick", count: 2, tag: null },
    })
    add({ kind: "entity.merge", count: 2 }, { sourcePos: [1, 3, 4] })
    add({ kind: "entity.remove" }, { targetPos: [1, 3, 4] })
    const view = buildTraceView(trace([], rows))
    for (const mode of ["compact", "full"] as const) {
      const text = formatTraceText(view, { mode, lang: "en", effectiveOnly: true })
      expect(text).toMatch(/Entity spawned:.*stick/i)
      expect(text).toContain("Item entities merged: moved 2 items")
      expect(text).toContain("Entity removed")
    }
  })

  it("labels the notified piston head rather than the enclosing piston callback", () => {
    const { rows, add } = log()
    const head: Pos = [2, 4, 4]
    add(
      {
        kind: "nc.call",
        ...nc,
        sourceBlock: "minecraft:piston_head",
        updateCore: head,
        neighborPos: head,
        except: null,
      },
      { sourcePos: pos, targetPos: null },
    )
    expect(fullText(trace(rows))).toContain(
      "[方块 (2,4,4)] 发出 NC 更新：更新核 (2,4,4)，来自 PistonHead [无效]\n",
    )
  })

  it("retains duplicate requests and no-op scheduled callbacks without making them effective", () => {
    const start = log()
    start.add({ kind: "tileTick.enqueue", item, delay: 1 })
    start.add(
      { kind: "tileTick.duplicate", item: { ...item, triggerTick: 5 }, delay: 5 },
      { fromEventId: [0, 0] },
    )
    const tick = log(1)
    const origin = { fromEventId: [0, 0] } satisfies Partial<EventBase>
    tick.add({ kind: "tileTick.dequeue", item }, origin)
    tick.add({ kind: "tileTick.execute.begin", item, state: comparator }, origin)
    tick.add({ kind: "tileTick.execute.end", item }, origin)
    const frames = trace(start.rows, tick.rows)
    const jsonl = formatTraceJsonl(frames)
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line))
    expect(jsonl.map(({ depth, label, effective }) => [depth, label, effective])).toEqual([
      [0, "Comparator (2,3,4)", true],
      [0, "Comparator (2,3,4)", false],
      [0, "Comparator (2,3,4)", false],
      [0, "Comparator (2,3,4)", false],
      [0, "Comparator (2,3,4)", false],
    ])
    expect(jsonl.map(({ depth: _d, label: _l, effective: _e, ...event }) => event)).toEqual([
      ...start.rows,
      ...tick.rows,
    ])
    const all = fullText(frames, { baseTick: 100, style: "indent" })
    expect(all).toContain("[游戏刻 101]\n")
    expect(all).toContain(
      "重复添加计划刻事件（请求到期刻 105，延迟 5，优先级 0）（来自刻 100 的登记） [无效]",
    )
    expect(formatTraceText(buildTraceView(frames, { baseTick: 100 }))).toContain(
      "添加计划刻事件失败：已在队列（请求到期刻 105） [无效]",
    )
    expect(fullText(frames, { baseTick: 100, effectiveOnly: true, style: "indent" })).toBe(
      "[游戏刻 100]\n" +
        "  [Comparator (2,3,4)] 添加计划刻事件（到期刻 101，延迟 1，优先级 0）\n" +
        "  [Comparator (2,3,4)] 重复添加计划刻事件（请求到期刻 105，延迟 5，优先级 0）（来自刻 100 的登记） [无效]\n",
    )
  })

  it("marks an unchanged PP response and its updater registration ineffective", () => {
    const { rows, add } = log()
    add({ kind: "pp.call", ...pp })
    const links = { parent: [0, 0], updateEntryId: [0, 1] } satisfies Partial<EventBase>
    add({ kind: "update.enqueue", entryKind: "StateReplacementEntry", ...entry }, links)
    add({ kind: "pp.respond.begin", ...pp, state: comparator }, links)
    add({ kind: "pp.respond.end", ...pp, returned: comparator }, links)
    const frames = trace(rows)
    expect(frames[0]!.rows.map((row) => [row.depth, row.effective])).toEqual([
      [0, false],
      [1, false],
      [2, false],
      [2, false],
    ])
    expect(fullText(frames, { effectiveOnly: true })).toBe("")
  })

  it("keeps the queued PP replacement under the call that owns the write", () => {
    const { rows, add } = log()
    add({ kind: "pp.call", ...pp })
    const links = { parent: [0, 0], updateEntryId: [0, 1] } satisfies Partial<EventBase>
    add({ kind: "update.enqueue", entryKind: "StateReplacementEntry", ...entry }, links)
    add({ kind: "pp.respond.begin", ...pp, state: comparator }, links)
    add({ kind: "pp.respond.end", ...pp, returned: null }, links)
    add(
      { kind: "world.write", before: { state: comparator }, after: { state: null }, flags: 2 },
      { parent: [0, 0] },
    )
    const frames = trace(rows)
    expect(fullText(frames, { effectiveOnly: true, style: "indent" })).toBe(
      "[游戏刻 0]\n" +
        "  [Comparator (2,3,4)] 发出 PP 更新：来自 Air (2,3,4)\n" +
        "    [Comparator (2,3,4)] 状态改变：minecraft:comparator → minecraft:air @玩家操作\n",
    )
    const view = buildTraceView(frames)
    const call = projectView(view, { mode: "compact", effectiveOnly: false })[0]?.roots[0]
    expect(call).toMatchObject({
      key: "pp.call",
      params: { changed: "minecraft:comparator → minecraft:air" },
      eventIds: [
        [0, 0],
        [0, 1],
        [0, 2],
        [0, 3],
      ],
      children: [{ key: "world.write", eventIds: [[0, 4]] }],
    })
    expect(formatTraceText(view)).toContain(
      "发出 PP 更新：来自 Air (2,3,4) → 改为 minecraft:comparator → minecraft:air",
    )
  })

  it("propagates a scheduled tick through the NC response, dispatch, registration and call", () => {
    const { rows, add } = log()
    add({ kind: "nc.call", ...nc, except: null })
    const links = { parent: [0, 0], updateEntryId: [0, 1] } satisfies Partial<EventBase>
    add({ kind: "update.enqueue", entryKind: "SimpleEntry", ...entry }, links)
    add({ kind: "nc.dispatch", ...ncDelivery }, links)
    add({ kind: "nc.respond.begin", ...ncDelivery, state: comparator }, links)
    add({ kind: "tileTick.enqueue", item, delay: 1 }, { parent: [0, 3] })
    add({ kind: "nc.respond.end", ...ncDelivery }, links)
    expect(trace(rows)[0]!.rows.map((row) => [row.depth, row.effective])).toEqual([
      [0, true],
      [1, true],
      [2, true],
      [3, true],
      [4, true],
      [3, true],
    ])
  })

  it("keeps work deferred by one six-way direction under that direction, before the next delivery", () => {
    const { rows, add } = log()
    const group = { ...nc, updateCore: pos }
    const west = { ...group, directionFromCore: "west" } as const
    const east = { ...group, directionFromCore: "east" } as const
    const groupLinks = { parent: [0, 0], updateEntryId: [0, 1] } satisfies Partial<EventBase>
    const deferredLinks = { parent: [0, 4], updateEntryId: [0, 5] } satisfies Partial<EventBase>
    add({ kind: "nc.call", ...group, except: null })
    add({ kind: "update.enqueue", ...entry, entryKind: "SixWayEntry", updateCore: pos }, groupLinks)
    add({ kind: "nc.dispatch", ...west }, groupLinks)
    add({ kind: "nc.respond.begin", ...west, state: comparator }, groupLinks)
    add({ kind: "nc.call", ...nc, except: null }, { parent: [0, 3] })
    add(
      {
        kind: "update.enqueue",
        ...entry,
        entryKind: "SimpleEntry",
        parentEntryId: [0, 1],
        directionFrame: "west",
      },
      deferredLinks,
    )
    add({ kind: "nc.respond.end", ...west }, groupLinks)
    add({ kind: "nc.dispatch", ...ncDelivery }, deferredLinks)
    add({ kind: "nc.respond.begin", ...ncDelivery, state: comparator }, deferredLinks)
    add({ kind: "tileTick.enqueue", item, delay: 1 }, { parent: [0, 8] })
    add({ kind: "nc.respond.end", ...ncDelivery }, deferredLinks)
    add({ kind: "nc.dispatch", ...east }, groupLinks)
    add({ kind: "nc.respond.begin", ...east, state: comparator }, groupLinks)
    add({ kind: "nc.respond.end", ...east }, groupLinks)

    const frames = trace(rows)
    const directions = frames[0]!.roots[0]!.children[0]!.children
    expect(directions.map(({ event, effective }) => [event.seq, effective])).toEqual([
      [2, true],
      [11, false],
    ])
    expect(directions[0]!.children[0]!.children[0]!.event.seq).toBe(4)
    expect(
      fullText(frames, { style: "indent" }).match(
        /\* [西东] → [^\n]*|派发 NC 更新[^\n]*|响应 NC 更新结束[^\n]*|添加计划刻事件[^\n]*/g,
      ),
    ).toEqual([
      "* 西 → Comparator (2,3,4)",
      "派发 NC 更新",
      "添加计划刻事件（到期刻 1，延迟 1，优先级 0）",
      "响应 NC 更新结束",
      "响应 NC 更新结束",
      "* 东 → Comparator (2,3,4) [无效]",
      "响应 NC 更新结束 [无效]",
    ])
  })

  it("attaches a core note particle to its otherwise inert block-event callback", () => {
    const tick = log(1)
    const key = { pos, block: "minecraft:note_block", eventType: 0, data: 0 }
    const links = { phase: "blockEvents", fromEventId: { origin: "checkpoint" } } as const
    tick.add({ kind: "blockEvent.dequeue", key }, links)
    tick.add({ kind: "blockEvent.execute.begin", key, state: key.block }, links)
    tick.add({ kind: "blockEvent.execute.end", key, handled: true }, links)
    tick.add({ kind: "blockEvent.dequeue", key }, links)
    tick.add({ kind: "blockEvent.execute.begin", key, state: key.block }, links)
    tick.add({ kind: "blockEvent.execute.end", key, handled: true }, links)
    const core: Core = {
      entryFrame: { delta: [], writes: [], effects: [] },
      frames: [
        {
          delta: [],
          writes: [],
          effects: [
            { type: "noteParticle", pos, note: 4, sourceEventId: [1, 1] },
            { type: "noteParticle", pos, note: 5, sourceEventId: [1, 4] },
          ],
        },
      ],
    }
    const frames = buildTrace(core, { entryFrame: [], frames: [tick.rows] })
    expect(frames[1]!.rows.map((row) => [row.event.kind, row.effective])).toEqual([
      ["blockEvent.dequeue", false],
      ["blockEvent.execute.begin", true],
      ["blockEvent.execute.end", true],
      ["noteParticle", true],
      ["blockEvent.dequeue", false],
      ["blockEvent.execute.begin", true],
      ["blockEvent.execute.end", true],
      ["noteParticle", true],
    ])
    expect(fullText(frames, { effectiveOnly: true, style: "indent" })).toBe(
      "[游戏刻 1]\n" +
        "  [NoteBlock (2,3,4)] 执行方块事件（类型 0，数据 0） @方块事件（入口已有）\n" +
        "    [NoteBlock (2,3,4)] 发出音符粒子：note=4\n" +
        "  [NoteBlock (2,3,4)] 执行方块事件结束（入口已有）\n" +
        "  [NoteBlock (2,3,4)] 执行方块事件（类型 0，数据 0） @方块事件（入口已有）\n" +
        "    [NoteBlock (2,3,4)] 发出音符粒子：note=5\n" +
        "  [NoteBlock (2,3,4)] 执行方块事件结束（入口已有）\n",
    )
  })

  it("keeps failed work visible without treating it or its tick as a mutation", () => {
    const tick = log(1)
    const key = { pos, block: "minecraft:piston", eventType: 0, data: 5 }
    const origin = { fromEventId: { origin: "checkpoint" } } as const
    tick.add({ kind: "tileTick.dequeue", item }, origin)
    tick.add({ kind: "tileTick.skip", item, reason: "type_mismatch", state: null }, origin)
    tick.add({ kind: "blockEvent.enqueue", key })
    tick.add({ kind: "blockEvent.duplicate", key }, { fromEventId: [1, 2] })
    tick.add({ kind: "blockEvent.skip", key, reason: "type_mismatch", state: null }, origin)
    const failure = log(2)
    failure.add({ kind: "blockEvent.dequeue", key }, origin)
    failure.add({ kind: "blockEvent.execute.begin", key, state: key.block }, origin)
    failure.add(
      { kind: "blockEvent.execute.end", key, handled: false, reason: "push_failed" },
      origin,
    )
    const rejected = log(3)
    rejected.add({ kind: "blockEvent.reject", key, reason: "outside_simulation" })
    const view = buildTraceView(trace([], tick.rows, failure.rows, rejected.rows))
    expect(formatTraceText(view, { effectiveOnly: true })).toBe(
      "[游戏刻 1]\n" +
        "[Comparator (2,3,4)] 执行计划刻事件失败：方块类型不符 [无效]\n" +
        "[Piston (2,3,4)] 添加方块事件（类型 0，数据 5）\n" +
        "[Piston (2,3,4)] 添加方块事件（类型 0，数据 5）失败：已在队列 [无效]\n" +
        "[Piston (2,3,4)] 执行方块事件（类型 0，数据 5）失败：方块类型不符 [无效]\n" +
        "[游戏刻 2]\n" +
        "[Piston (2,3,4)] 执行方块事件（类型 0，数据 5） @方块事件 [无效]\n" +
        "* 执行失败：推动受阻或超出推动上限 * [无效]\n",
    )
    const full = projectView(view, { mode: "full", effectiveOnly: true })
    expect(full.map((frame) => frame.roots.map((node) => [node.key, node.effective]))).toEqual([
      [
        ["tileTick.skip", false],
        ["blockEvent.enqueue", true],
        ["blockEvent.duplicate", false],
        ["blockEvent.skip", false],
      ],
      [["blockEvent.execute.begin", false]],
    ])
    expect(full[1]?.roots[0]?.params).toMatchObject({ handled: false, reason: "push_failed" })
  })

  it("folds an out-of-range direction into an adjacent inert run and shows the effective PP state diff", () => {
    const { rows, add } = log()
    const directions = ["west", "east", "north", "south", "down", "up"] as const
    const off = `${comparator}[powered=false]`
    const on = `${comparator}[powered=true]`
    const positions: Pos[] = [
      [1, 3, 4],
      [3, 3, 4],
      [2, 3, 3],
      [2, 3, 5],
      [2, 2, 4],
      [2, 4, 4],
    ]
    for (const [i, dir] of directions.entries()) {
      const targetPos = positions[i]!
      const fields = { ...pp, directionFromCore: dir, updateCore: pos }
      const seq = rows.length
      add({ kind: "pp.call", ...fields }, { targetPos })
      const links = {
        parent: [0, seq],
        updateEntryId: [0, seq + 1],
        targetPos,
      } satisfies Partial<EventBase>
      add(
        {
          ...entry,
          kind: "update.enqueue",
          entryKind: "StateReplacementEntry",
          updateCore: pos,
          targets: [targetPos],
        },
        links,
      )
      if (i === 0) add({ kind: "pp.drop", ...fields, reason: "outside_simulation" }, links)
      else {
        add({ kind: "pp.respond.begin", ...fields, state: i === 2 ? off : null }, links)
        add({ kind: "pp.respond.end", ...fields, returned: i === 2 ? on : null }, links)
      }
      if (i === 2) {
        add(
          { kind: "world.write", before: { state: off }, after: { state: on }, flags: 2 },
          { parent: [0, seq], targetPos },
        )
      }
    }
    const view = buildTraceView(trace(rows))
    const compact = projectView(view, { mode: "compact", effectiveOnly: false })
    expect(compact[0]?.roots[0]?.children.map((child) => child.params)).toEqual([
      { directions: ["west", "east"] },
      { direction: "north", changed: "powered=true" },
      { directions: ["south", "down", "up"] },
    ])
    const effective = projectView(view, { mode: "compact", effectiveOnly: true })
    expect(effective[0]?.roots[0]?.children.map((child) => child.params)).toEqual([
      { direction: "north", changed: "powered=true" },
    ])
    expect(formatTraceText(view)).toBe(
      "[游戏刻 0]\n" +
        "发出 PP 更新：更新核 (2,3,4)：\n" +
        "* [西, 东] [无效]\n" +
        "* 北 → Comparator (2,3,3) → 改为 powered=true\n" +
        "  └── 状态改变：powered=true\n" +
        "* [南, 下, 上] [无效]\n" +
        "* PP 更新完成 *\n",
    )
    expect(formatTraceText(view, { style: "indent" })).toContain(
      "    * 北 → Comparator (2,3,3) → 改为 powered=true\n",
    )
  })

  it("does not display a prospective direct PP return as an effective change", () => {
    const { rows, add } = log()
    const fields = { ...pp, mode: "direct", flags: null, updateDepth: null } as const
    const links = { parent: [0, 0] } satisfies Partial<EventBase>
    const off = `${comparator}[powered=false]`
    add({ kind: "pp.call", ...fields })
    add({ kind: "pp.respond.begin", ...fields, state: off }, links)
    add({ kind: "pp.respond.end", ...fields, returned: `${comparator}[powered=true]` }, links)
    expect(formatTraceText(buildTraceView(trace(rows)))).toBe("")
  })

  it("draws causal branches, prunes ineffective nodes, and closes pairs below their children", () => {
    const tick = log(1)
    const links = { fromEventId: { origin: "checkpoint" } } as const
    const parent = { parent: [1, 0] } satisfies Partial<EventBase>
    const off = `${comparator}[powered=false]`
    const on = `${comparator}[powered=true]`
    tick.add({ kind: "tileTick.execute.begin", item, state: off }, links)
    tick.add(
      { kind: "world.write", before: { state: off }, after: { state: on }, flags: 2 },
      parent,
    )
    tick.add(
      { kind: "nc.call", ...nc, sourceBlock: comparator, updateCore: pos, except: null },
      { ...parent, sourcePos: pos },
    )
    const delivery = { parent: [1, 2], updateEntryId: [1, 3] } satisfies Partial<EventBase>
    tick.add(
      { kind: "update.enqueue", ...entry, entryKind: "SixWayEntry", updateCore: pos },
      delivery,
    )
    const east = {
      ...ncDelivery,
      sourceBlock: comparator,
      directionFromCore: "east",
      updateCore: pos,
    } as const
    const observerPos: Pos = [3, 3, 4]
    tick.add({ kind: "nc.dispatch", ...east }, { ...delivery, targetPos: observerPos })
    tick.add(
      { kind: "nc.respond.begin", ...east, state: "minecraft:observer" },
      { ...delivery, targetPos: observerPos },
    )
    tick.add(
      {
        kind: "tileTick.enqueue",
        item: { ...item, triggerTick: 2, pos: observerPos, block: "minecraft:observer" },
        delay: 1,
      },
      { parent: [1, 5], targetPos: observerPos },
    )
    tick.add({ kind: "nc.respond.end", ...east }, { ...delivery, targetPos: observerPos })
    tick.add(
      {
        kind: "tileTick.query",
        key: { pos, block: comparator },
        query: "isQueued",
        result: false,
      },
      parent,
    )
    tick.add({ kind: "tileTick.execute.end", item }, links)
    const frames = trace([], tick.rows)
    expect(fullText(frames)).toBe(
      "[游戏刻 1]\n" +
        "[Comparator (2,3,4)] 执行计划刻事件 @计划刻（入口已有）：\n" +
        "├── 状态改变：powered=true\n" +
        "├── 发出 NC 更新：更新核 (2,3,4)，来自 Comparator\n" +
        "│   ├── 登记更新器条目：SixWayEntry\n" +
        "│   * 东 → Observer (3,3,4)\n" +
        "│     └── 响应 NC 更新\n" +
        "│         └── 添加计划刻事件（到期刻 2，延迟 1，优先级 0）\n" +
        "│         * 响应 NC 更新完成 *\n" +
        "│   * NC 更新完成 *\n" +
        "└── 查询计划刻事件：isQueued=false [无效]\n" +
        "* 执行计划刻事件完成 *\n",
    )
    expect(fullText(frames, { effectiveOnly: true })).toBe(
      "[游戏刻 1]\n" +
        "[Comparator (2,3,4)] 执行计划刻事件 @计划刻（入口已有）：\n" +
        "├── 状态改变：powered=true\n" +
        "└── 发出 NC 更新：更新核 (2,3,4)，来自 Comparator\n" +
        "    ├── 登记更新器条目：SixWayEntry\n" +
        "    * 东 → Observer (3,3,4)\n" +
        "      └── 响应 NC 更新\n" +
        "          └── 添加计划刻事件（到期刻 2，延迟 1，优先级 0）\n" +
        "          * 响应 NC 更新完成 *\n" +
        "    * NC 更新完成 *\n" +
        "* 执行计划刻事件完成 *\n",
    )
  })
})

const ingot = { id: "minecraft:iron_ingot", count: 1, tag: null }

it("nests hopper transfer inventory writes and comparator NC in both languages", () => {
  const { rows, add } = log(1)
  const left: Pos = [1, 3, 4]
  const right: Pos = [3, 3, 4]
  const clock = { phase: "blockEntities" } as const
  const transfer = {
    ...clock,
    sourcePos: pos,
    targetPos: left,
    parent: [1, 0],
  } satisfies Partial<EventBase>
  const moved = { ...clock, parent: [1, 1] } satisfies Partial<EventBase>
  const callback = { ...clock, targetPos: right, parent: [1, 4] } satisfies Partial<EventBase>
  const neighbor = { ...ncDelivery, sourceBlock: "minecraft:chest", neighborPos: right }
  add({ kind: "ticker.execute.begin", motion: null }, clock)
  add({ kind: "transfer.begin", mode: "push" }, transfer)
  add({ kind: "world.inventory", slot: 0, before: ingot, after: null }, moved)
  add(
    { kind: "world.inventory", slot: 0, before: null, after: ingot },
    { ...moved, targetPos: left },
  )
  add({ kind: "nc.call", ...neighbor, except: null }, { ...moved, targetPos: right })
  add({ kind: "nc.respond.begin", ...neighbor, state: comparator }, callback)
  add({ kind: "world.comparatorOutput", before: 0, after: 1 }, { ...callback, parent: [1, 5] })
  add({ kind: "nc.respond.end", ...neighbor }, callback)
  add({ kind: "transfer.end", moved: ingot }, transfer)
  add({ kind: "ticker.execute.end", motion: null }, clock)
  const empty = { delta: [], writes: [], effects: [] }
  const view = buildTraceView(
    buildTrace(
      { entryFrame: empty, frames: [empty] },
      { entryFrame: [], frames: [rows] },
      { blockIndexes: { "minecraft:chest": [left], "minecraft:hopper": [pos] } },
    ),
  )

  expect(formatTraceText(view, { effectiveOnly: true })).toBe(
    "[游戏刻 1]\n" +
      "[Hopper (2,3,4)] 方块实体刻：\n" +
      "└── 漏斗输出 → Chest (1,3,4)：转移 minecraft:iron_ingot×1\n" +
      "    ├── [方块 (2,3,4)] 库存 槽0：minecraft:iron_ingot×1 → 空\n" +
      "    ├── [方块 (1,3,4)] 库存 槽0：空 → minecraft:iron_ingot×1\n" +
      "    └── [Comparator (3,3,4)] 发出 NC 更新：目标 (3,3,4)，来自 Chest\n" +
      "        └── 比较器输出 0 → 1\n",
  )
  expect(formatTraceText(view, { lang: "en", effectiveOnly: true })).toBe(
    "[tick 1]\n" +
      "[Hopper (2,3,4)] Block entity tick:\n" +
      "└── Hopper pushes to Chest (1,3,4): Moved minecraft:iron_ingot×1\n" +
      "    ├── [Block (2,3,4)] inventory slot 0: minecraft:iron_ingot×1 → empty\n" +
      "    ├── [Block (1,3,4)] inventory slot 0: empty → minecraft:iron_ingot×1\n" +
      "    └── [Comparator (3,3,4)] NC update sent: target (3,3,4), from Chest\n" +
      "        └── comparator output 0 → 1\n",
  )
})

it("retains draws, sampled random ticks with mutations, and counter additions", () => {
  const { rows, add } = log(1)
  const phase = { phase: "randomTicks" } as const
  const sapling = "minecraft:oak_sapling[stage=1]"
  add({ kind: "randomTick.begin", state: sapling }, phase)
  const growth = { ...phase, parent: [1, 0] } satisfies Partial<EventBase>
  add(
    {
      kind: "world.write",
      before: { state: sapling },
      after: { state: "minecraft:oak_log" },
      flags: 19,
    },
    growth,
  )
  add({ kind: "randomTick.end" }, phase)
  add({ kind: "random.sample", site: "tree", sample: 1, samples: 4 }, phase)
  add({ kind: "random.pick", site: "dispenseSlot", weights: [1 / 3, 1 / 3, 1 / 3], outcome: 2 })
  add({ kind: "random.pick", site: "composter", weights: [0.35, 0.65], outcome: 1 })
  add({ kind: "random.pick", site: "boneMeal", weights: [0.55, 0.45], outcome: 0 })
  add({ kind: "counter.add", color: "red", item: { ...ingot, count: 3 } })
  const view = buildTraceView(trace([], rows))
  expect(formatTraceText(view, { effectiveOnly: true })).toBe(
    "[游戏刻 1]\n" +
      "[OakSapling (2,3,4)] 随机刻：\n" +
      "└── [OakLog (2,3,4)] 状态改变：minecraft:oak_sapling → minecraft:oak_log\n" +
      "[OakLog (2,3,4)] 树形抽样 2/4\n" +
      "[OakLog (2,3,4)] 随机选择槽位（33.33%）\n" +
      "[OakLog (2,3,4)] 堆肥成功（65%）\n" +
      "[OakLog (2,3,4)] 骨粉催熟失败（55%）\n" +
      "[OakLog (2,3,4)] 计数器（red）+3 iron_ingot\n",
  )
  expect(formatTraceText(view, { lang: "en", effectiveOnly: true })).toBe(
    "[tick 1]\n" +
      "[OakSapling (2,3,4)] Random tick:\n" +
      "└── [OakLog (2,3,4)] state changed: minecraft:oak_sapling → minecraft:oak_log\n" +
      "[OakLog (2,3,4)] Tree shape sample 2/4\n" +
      "[OakLog (2,3,4)] Random slot (33.33%)\n" +
      "[OakLog (2,3,4)] Composting succeeds (65%)\n" +
      "[OakLog (2,3,4)] Bone meal fails (55%)\n" +
      "[OakLog (2,3,4)] Counter (red) +3 iron_ingot\n",
  )
})

it.each(["compact", "full"] as const)("renders the entry seed in %s traces", (mode) => {
  const { rows, add } = log()
  add({ kind: "random.seed", seed: 1, seeds: 4 }, { targetPos: null })
  const frames = trace(rows)
  const view = buildTraceView(frames)
  expect(formatTraceText(view, { mode, effectiveOnly: true })).toBe("[游戏刻 0]\n随机种子 2/4\n")
  expect(formatTraceText(view, { mode, lang: "en", effectiveOnly: true })).toBe(
    "[tick 0]\nRandom seed 2/4\n",
  )
  expect(buildSteps(frames)).toMatchObject([{ kind: "random.seed", effective: true }])
})

it("hides a rolled-back hopper pull but keeps a failed insert with a nested random draw", () => {
  const { rows, add } = log(1)
  const links = { sourcePos: [2, 4, 4] } satisfies Partial<EventBase>
  add({ kind: "transfer.begin", mode: "pull" }, links)
  const rollback = {
    ...links,
    parent: [1, 0],
    targetPos: links.sourcePos,
  } satisfies Partial<EventBase>
  add({ kind: "world.inventory", slot: 0, before: ingot, after: null }, rollback)
  add({ kind: "world.inventory", slot: 0, before: null, after: ingot }, rollback)
  add({ kind: "transfer.end", moved: null }, links)
  add({ kind: "transfer.begin", mode: "insert" }, links)
  add(
    { kind: "random.pick", site: "composter", weights: [0.4, 0.6], outcome: 0 },
    { parent: [1, 4] },
  )
  add({ kind: "transfer.end", moved: null }, links)
  const frames = trace([], rows)
  expect(
    buildSteps(frames)
      .filter((step) => step.kind === "transfer.begin" || step.kind === "transfer.end")
      .map((step) => [step.pos, step.effective]),
  ).toEqual([
    [links.sourcePos, false],
    [links.sourcePos, false],
    [pos, true],
    [pos, true],
  ])

  expect(fullText(frames)).toContain("漏斗吸入 ← 方块 (2,4,4)：未转移： [无效]\n")
  expect(fullText(frames, { lang: "en" })).toContain(
    "Hopper pulls from Block (2,4,4): Nothing moved: [ineffective]\n",
  )
  const view = buildTraceView(frames)
  expect(formatTraceText(view, { effectiveOnly: true })).toBe(
    "[游戏刻 1]\n投掷器送入 → 方块 (2,3,4)：未转移：\n└── [方块 (2,3,4)] 堆肥失败（40%）\n",
  )
  expect(formatTraceText(view, { lang: "en", effectiveOnly: true })).toBe(
    "[tick 1]\nDropper inserts into Block (2,3,4): Nothing moved:\n└── [Block (2,3,4)] Composting fails (40%)\n",
  )
})

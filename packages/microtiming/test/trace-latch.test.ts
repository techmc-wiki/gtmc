import { expect, it } from "vite-plus/test"

import { buildTrace, buildTraceView, formatTraceText } from "../src/wire"
import { branchFor, compileWith, trackOf } from "./helpers"

// The reference log names Observer2/3/4 at y=3/4/5; the fixture uses blueprint coordinates.
const observer = "minecraft:observer[facing=down,powered=false]"
const fixture = compileWith(
  [
    [[0, 0, 1], "minecraft:note_block[instrument=harp,note=2,powered=false]"],
    [[0, 0, 2], "minecraft:red_concrete"],
    [[0, 1, 1], observer],
    [[0, 2, 1], "minecraft:note_block[instrument=basedrum,note=3,powered=false]"],
    [[0, 2, 2], "minecraft:lime_concrete"],
    [[0, 3, 1], observer],
    [[0, 4, 1], observer],
    [[0, 5, 0], "minecraft:dropper[facing=up,triggered=false]"],
    [[0, 5, 1], observer],
    [[0, 5, 2], "minecraft:white_stained_glass"],
    [[0, 6, 0], "minecraft:dropper[facing=down,triggered=false]"],
    [[0, 6, 1], "minecraft:white_concrete"],
    [[0, 6, 2], "minecraft:comparator[facing=north,mode=compare,powered=false]"],
    [[40, 5, 1], observer], // Outside the domain and never mentioned by a trace.
  ],
  {
    bounds: { min: [-3, -3, -3], max: [3, 9, 5] },
    placementOffset: [20, 60, -40],
    defaultRoot: "cold",
    actions: {
      reset: { type: "note_block", at: [0, 0, 1] },
      set: { type: "note_block", at: [0, 2, 1] },
    },
    nodes: {
      cold: { on: { set: { ticks: "quiet", to: "set" }, reset: { ticks: "quiet", to: "cold" } } },
      set: { on: { set: { ticks: "quiet", to: "set" }, reset: { ticks: "quiet", to: "cold" } } },
    },
  },
  [
    [
      [0, 5, 0],
      {
        id: "minecraft:dropper",
        Items: [{ Slot: 0, id: "minecraft:white_stained_glass", Count: 1 }],
      },
    ],
    [[0, 6, 0], { id: "minecraft:dropper", Items: [] }],
    [[0, 6, 2], { id: "minecraft:comparator", OutputSignal: 0 }],
  ],
)

it("matches the RS latch set log in order and nesting, including effective detail omitted by the reference", () => {
  const { manifest } = fixture
  const { core, events } = trackOf(fixture, branchFor(fixture, manifest.defaultRootNodeId, "set"))
  const options = { placementOffset: manifest.placementOffset, style: "indent" } as const
  const frames = buildTrace(core, events, options)
  const text = formatTraceText(buildTraceView(frames), {
    ...options,
    mode: "full",
    effectiveOnly: true,
  })
  // Keep every line: the golden expands the reference's collapsed action and NC/PP scopes.
  // Effectiveness filtering omits no-op callbacks but keeps the duplicate request's causal path.
  expect(text).toMatchInlineSnapshot(`
    "[游戏刻 0] @玩家操作
      [NoteBlock (0,2,1)] 玩家操作开始：set
        [NoteBlock (0,2,1)] 状态改变：note=4 @玩家操作
        发出 PP 更新：更新核 (0,2,1)
          * 上 → Observer (0,3,1)
            [Observer (0,3,1)] 登记更新器条目：StateReplacementEntry
              [Observer (0,3,1)] 响应 PP 更新开始：down
                [Observer (0,3,1)] 添加计划刻事件（到期刻 2，延迟 2，优先级 0）
              [Observer (0,3,1)] 响应 PP 更新结束：返回 minecraft:observer[facing=down,powered=false]
        PP 更新完成
      [NoteBlock (0,2,1)] 玩家操作结束
    [游戏刻 2]
      [Observer (0,3,1)] 执行计划刻事件 @计划刻（来自刻 0 的登记）
        [Observer (0,3,1)] 状态改变：powered=true
        发出 PP 更新：更新核 (0,3,1)
          * 上 → Observer (0,4,1)
            [Observer (0,4,1)] 登记更新器条目：StateReplacementEntry
              [Observer (0,4,1)] 响应 PP 更新开始：down
                [Observer (0,4,1)] 添加计划刻事件（到期刻 4，延迟 2，优先级 0）
              [Observer (0,4,1)] 响应 PP 更新结束：返回 minecraft:observer[facing=down,powered=false]
        PP 更新完成
        [Observer (0,3,1)] 添加计划刻事件（到期刻 4，延迟 2，优先级 0）
      [Observer (0,3,1)] 执行计划刻事件结束（来自刻 0 的登记）
    [游戏刻 4]
      [Observer (0,4,1)] 执行计划刻事件 @计划刻（来自刻 2 的登记）
        [Observer (0,4,1)] 状态改变：powered=true
        发出 PP 更新：更新核 (0,4,1)
          * 上 → Observer (0,5,1)
            [Observer (0,5,1)] 登记更新器条目：StateReplacementEntry
              [Observer (0,5,1)] 响应 PP 更新开始：down
                [Observer (0,5,1)] 添加计划刻事件（到期刻 6，延迟 2，优先级 0）
              [Observer (0,5,1)] 响应 PP 更新结束：返回 minecraft:observer[facing=down,powered=false]
        PP 更新完成
        [Observer (0,4,1)] 添加计划刻事件（到期刻 6，延迟 2，优先级 0）
      [Observer (0,4,1)] 执行计划刻事件结束（来自刻 2 的登记）
      [Observer (0,3,1)] 执行计划刻事件 @计划刻（来自刻 2 的登记）
        [Observer (0,3,1)] 状态改变：powered=false
      [Observer (0,3,1)] 执行计划刻事件结束（来自刻 2 的登记）
    [游戏刻 6]
      [Observer (0,5,1)] 执行计划刻事件 @计划刻（来自刻 4 的登记）
        [Observer (0,5,1)] 状态改变：powered=true
        [Observer (0,5,1)] 添加计划刻事件（到期刻 8，延迟 2，优先级 0）
        [WhiteConcrete (0,6,1)] 发出 NC 更新：更新核 (0,6,1)，来自 Observer
          [WhiteConcrete (0,6,1)] 登记更新器条目：SixWayEntry
            * 北 → Dropper (0,6,0)
              [Dropper (0,6,0)] 响应 NC 更新开始
                [Dropper (0,6,0)] 添加计划刻事件（到期刻 10，延迟 4，优先级 0）
                [Dropper (0,6,0)] 状态改变：triggered=true
              [Dropper (0,6,0)] 响应 NC 更新结束
            * 南 → Comparator (0,6,2)
              [Comparator (0,6,2)] 响应 NC 更新开始
                [Comparator (0,6,2)] 添加计划刻事件（到期刻 8，延迟 2，优先级 0）
              [Comparator (0,6,2)] 响应 NC 更新结束
        [WhiteConcrete (0,6,1)] 发出更新结束
      [Observer (0,5,1)] 执行计划刻事件结束（来自刻 4 的登记）
      [Observer (0,4,1)] 执行计划刻事件 @计划刻（来自刻 4 的登记）
        [Observer (0,4,1)] 状态改变：powered=false
        [Observer (0,5,1)] 发出 NC 更新：更新核 (0,5,1)，来自 Observer
          [Observer (0,5,1)] 登记更新器条目：SixWayEntry
            * 北 → Dropper (0,5,0)
              [Dropper (0,5,0)] 响应 NC 更新开始
                [Dropper (0,5,0)] 添加计划刻事件（到期刻 10，延迟 4，优先级 0）
                [Dropper (0,5,0)] 状态改变：triggered=true
              [Dropper (0,5,0)] 响应 NC 更新结束
        [Observer (0,5,1)] 发出更新结束
      [Observer (0,4,1)] 执行计划刻事件结束（来自刻 4 的登记）
    [游戏刻 8]
      [Observer (0,5,1)] 执行计划刻事件 @计划刻（来自刻 6 的登记）
        [Observer (0,5,1)] 状态改变：powered=false
        [WhiteConcrete (0,6,1)] 发出 NC 更新：更新核 (0,6,1)，来自 Observer
          [WhiteConcrete (0,6,1)] 登记更新器条目：SixWayEntry
            * 北 → Dropper (0,6,0)
              [Dropper (0,6,0)] 响应 NC 更新开始
                [Dropper (0,6,0)] 状态改变：triggered=false
              [Dropper (0,6,0)] 响应 NC 更新结束
        [WhiteConcrete (0,6,1)] 发出更新结束
      [Observer (0,5,1)] 执行计划刻事件结束（来自刻 6 的登记）
    [游戏刻 10]
      [Dropper (0,5,0)] 执行计划刻事件 @计划刻（来自刻 6 的登记）
        投掷器送入 → Dropper (0,6,0)：转移 minecraft:white_stained_glass ×1
          [Dropper (0,6,0)] 库存改变：槽位 0，空 → minecraft:white_stained_glass ×1
          [Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper
            [Comparator (0,6,2)] 登记更新器条目：StatefulEntry
              [Comparator (0,6,2)] 派发 NC 更新
                [Comparator (0,6,2)] 响应 NC 更新开始
                  [Comparator (0,6,2)] 添加计划刻事件（到期刻 12，延迟 2，优先级 0）
                [Comparator (0,6,2)] 响应 NC 更新结束
          [Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper [无效]
            [Comparator (0,6,2)] 登记更新器条目：StatefulEntry [无效]
              [Comparator (0,6,2)] 派发 NC 更新 [无效]
                [Comparator (0,6,2)] 响应 NC 更新开始 [无效]
                  [Comparator (0,6,2)] 重复添加计划刻事件（请求到期刻 12，延迟 2，优先级 0）（来自刻 10 的登记） [无效]
                [Comparator (0,6,2)] 响应 NC 更新结束 [无效]
          [Dropper (0,5,0)] 库存改变：槽位 0，minecraft:white_stained_glass ×1 → 空
      [Dropper (0,5,0)] 执行计划刻事件结束（来自刻 6 的登记）
    [游戏刻 12]
      [Comparator (0,6,2)] 执行计划刻事件 @计划刻（来自刻 10 的登记）
        [Comparator (0,6,2)] 输出能量等级改变：0 → 1
        [Comparator (0,6,2)] 状态改变：powered=true
      [Comparator (0,6,2)] 执行计划刻事件结束（来自刻 10 的登记）
    "
  `)

  const full = formatTraceText(buildTraceView(frames), { ...options, mode: "full" })
  expect(
    full.match(/\[Dropper \(0,6,0\)\] 发出 NC 更新：目标 \(0,6,2\)，来自 Dropper[^\n]*/g),
  ).toEqual([
    "[Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper",
    "[Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper [无效]",
  ])
  expect(full).toContain("[Comparator (0,6,2)] 执行计划刻事件 @计划刻（来自刻 6 的登记） [无效]")
  expect(full).toContain("[Dropper (0,6,0)] 执行计划刻事件 @计划刻（来自刻 6 的登记） [无效]")
  expect(full).toContain(
    "[Comparator (0,6,2)] 重复添加计划刻事件（请求到期刻 12，延迟 2，优先级 0）（来自刻 10 的登记） [无效]",
  )
})

it("renders the compact RS latch set trace with runs and failures", () => {
  const { manifest } = fixture
  const { core, events } = trackOf(fixture, branchFor(fixture, manifest.defaultRootNodeId, "set"))
  const view = buildTraceView(buildTrace(core, events, manifest))
  const shown = formatTraceText(view, { placementOffset: manifest.placementOffset })
  expect(shown).toMatchInlineSnapshot(`
    "[游戏刻 0] 玩家操作：set @ NoteBlock (0,2,1)
    [NoteBlock (0,2,1)] 状态改变：note=4
    发出 PP 更新：更新核 (0,2,1)：
    * [西, 东, 北, 南, 下] [无效]
    * 上 → Observer (0,3,1)
      └── 添加计划刻事件（到期刻 2，+2）
    * PP 更新完成 *
    [游戏刻 2]
    [Observer (0,3,1)] 执行计划刻事件 @计划刻：
    ├── 状态改变：powered=true
    ├── 发出 PP 更新：更新核 (0,3,1)
    │   * [西, 东, 北, 南, 下] [无效]
    │   * 上 → Observer (0,4,1)
    │     └── 添加计划刻事件（到期刻 4，+2）
    │   * PP 更新完成 *
    └── 添加计划刻事件（到期刻 4，+2）
    [游戏刻 4]
    [Observer (0,4,1)] 执行计划刻事件 @计划刻：
    ├── 状态改变：powered=true
    ├── 发出 PP 更新：更新核 (0,4,1)
    │   * [西, 东, 北, 南, 下] [无效]
    │   * 上 → Observer (0,5,1)
    │     └── 添加计划刻事件（到期刻 6，+2）
    │   * PP 更新完成 *
    └── 添加计划刻事件（到期刻 6，+2）
    [Observer (0,3,1)] 执行计划刻事件 @计划刻：
    └── 状态改变：powered=false
    [游戏刻 6]
    [Observer (0,5,1)] 执行计划刻事件 @计划刻：
    ├── 状态改变：powered=true
    ├── 添加计划刻事件（到期刻 8，+2）
    └── 发出 NC 更新：更新核 (0,6,1)
        * [西, 东, 上] [无效]
        * 北 → Dropper (0,6,0)
          ├── 添加计划刻事件（到期刻 10，+4）
          └── 状态改变：triggered=true
        * 南 → Comparator (0,6,2)
          └── 添加计划刻事件（到期刻 8，+2）
        * NC 更新完成 *
    [Observer (0,4,1)] 执行计划刻事件 @计划刻：
    ├── 状态改变：powered=false
    └── 发出 NC 更新：更新核 (0,5,1)
        * [西, 东, 上] [无效]
        * 北 → Dropper (0,5,0)
          ├── 添加计划刻事件（到期刻 10，+4）
          └── 状态改变：triggered=true
        * [南] [无效]
        * NC 更新完成 *
    [游戏刻 8]
    [Observer (0,5,1)] 执行计划刻事件 @计划刻：
    ├── 状态改变：powered=false
    └── 发出 NC 更新：更新核 (0,6,1)
        * [西, 东, 上] [无效]
        * 北 → Dropper (0,6,0)
          └── 状态改变：triggered=false
        * [南] [无效]
        * NC 更新完成 *
    [游戏刻 10]
    [Dropper (0,5,0)] 执行计划刻事件 @计划刻：
    └── 投掷器送入 → Dropper (0,6,0)：转移 minecraft:white_stained_glass×1
        ├── [Dropper (0,6,0)] 库存 槽0：空 → minecraft:white_stained_glass×1
        ├── [Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper
        │   └── [Comparator (0,6,2)] 添加计划刻事件（到期刻 12，+2）
        ├── [Dropper (0,6,0)] 发出 NC 更新：目标 (0,6,2)，来自 Dropper [无效]
        │   └── [Comparator (0,6,2)] 添加计划刻事件失败：已在队列（请求到期刻 12） [无效]
        └── [Dropper (0,5,0)] 库存 槽0：minecraft:white_stained_glass×1 → 空
    [游戏刻 12]
    [Comparator (0,6,2)] 执行计划刻事件 @计划刻：
    ├── 比较器输出 0 → 1
    └── 状态改变：powered=true
    "
  `)
  const frame = view.find((candidate) => candidate.tick === 6)
  const north = frame?.roots
    .filter((root) => root.key === "tileTick.execute.begin")
    .flatMap((root) => root.children)
    .filter((child) => child.key === "nc.call")
    .flatMap((child) => child.children)
    .find((child) => child.key === "update.direction" && child.params.direction === "north")
  expect(north).toMatchObject({
    block: { type: "minecraft:dropper", index: 2 },
    eventIds: expect.arrayContaining([[6, expect.any(Number)]]),
  })
})

it("publishes per-type indexes in first-appearance order and uses them only for indexed labels", () => {
  const { manifest } = fixture
  expect(manifest.blockIndexes["minecraft:note_block"]).toEqual([
    [0, 0, 1],
    [0, 2, 1],
  ])
  expect(manifest.blockIndexes["minecraft:observer"]).toEqual([
    [0, 1, 1],
    [0, 3, 1],
    [0, 4, 1],
    [0, 5, 1],
  ])
  expect(manifest.blockIndexes["minecraft:comparator"]).toEqual([[0, 6, 2]])
  const { core, events } = trackOf(fixture, branchFor(fixture, manifest.defaultRootNodeId, "set"))
  const frames = buildTrace(core, events, manifest)
  const view = buildTraceView(frames)
  expect(
    formatTraceText(view, { indexedLabels: true, mode: "full", effectiveOnly: true }),
  ).toContain("[NoteBlock#2] 玩家操作开始：set：\n├── 状态改变：note=4 @玩家操作\n")
  expect(formatTraceText(view, { style: "indent" })).toContain("[Observer (0,3,1)] 添加计划刻事件")
})

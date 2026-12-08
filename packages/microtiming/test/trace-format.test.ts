import { expect, it } from "vite-plus/test"

import { formatTraceText, type NodeBase, type TraceViewFrame } from "../src/wire"

const node: Omit<NodeBase, "kind"> = {
  block: null,
  label: null,
  effective: true,
  eventIds: [[0, 0]],
  children: [],
}

it("omits ineffective direction runs in compact effective-only traces", () => {
  const view: TraceViewFrame[] = [
    {
      tick: 2,
      player: false,
      roots: [
        {
          ...node,
          key: "pp.group",
          kind: "pp.group",
          params: { pos: [0, 1, 0] },
          closing: true,
          children: [
            {
              ...node,
              key: "update.run",
              kind: "update.run",
              params: { directions: ["west", "east"] },
              effective: false,
              summary: true,
              eventIds: [
                [0, 1],
                [0, 2],
              ],
            },
            {
              ...node,
              key: "update.direction",
              kind: "update.direction",
              params: { direction: "up", changed: "powered=true" },
              label: "Observer (0,2,0)",
              eventIds: [[0, 3]],
            },
          ],
        },
      ],
    },
  ]
  expect(formatTraceText(view, { effectiveOnly: true })).toBe(
    "[游戏刻 2]\n发出 PP 更新：更新核 (0,1,0)：\n* 上 → Observer (0,2,0) → 改为 powered=true\n* PP 更新完成 *\n",
  )
})

it("renders a full English tree including door half, indexed and unknown labels, and failures", () => {
  const view: readonly TraceViewFrame[] = [
    {
      tick: 0,
      player: true,
      roots: [
        {
          ...node,
          key: "action.begin",
          kind: "action.begin",
          params: { actionId: "open", half: "upper" },
          label: "OakDoor (0,1,0)",
          indexedLabel: "OakDoor#1",
          closing: true,
          children: [
            {
              ...node,
              key: "nc.call",
              kind: "nc.call",
              params: { pos: [10, 61, -40], source: "minecraft:oak_door", origin: "checkpoint" },
              block: { pos: [10, 61, -40], type: null },
              effective: false,
              closing: true,
              eventIds: [[0, 1]],
            },
            {
              ...node,
              key: "blockEvent.execute.begin",
              kind: "blockEvent.execute.begin",
              params: {
                eventType: 0,
                data: 5,
                handled: false,
                reason: "push_failed",
                origin: [0, 2],
              },
              label: "Piston (2,1,0)",
              effective: false,
              failure: true,
              closing: true,
              eventIds: [
                [0, 3],
                [0, 4],
              ],
            },
          ],
        },
      ],
    },
  ]
  expect(
    formatTraceText(view, {
      lang: "en",
      mode: "full",
      indexedLabels: true,
      placementOffset: [10, 60, -40],
    }),
  ).toBe(
    [
      "[tick 0] @player action",
      "[OakDoor#1] player action began: open (upper):",
      "├── [Block (0,1,0)] NC update sent: target (0,1,0), from OakDoor (from entry) [ineffective]",
      "│   * NC update completed * [ineffective]",
      "└── [Piston (2,1,0)] execute block event (type 0, data 5) @block-event (registered at tick 0) [ineffective]",
      "    * block event execution completed: unhandled (the push was blocked or exceeded the limit) * [ineffective]",
      "* player action completed *",
      "",
    ].join("\n"),
  )
  expect(formatTraceText(view, { lang: "en", style: "indent", mode: "full" })).toBe(
    [
      "[tick 0] @player action",
      "  [OakDoor (0,1,0)] player action began: open (upper)",
      "    [Block (10,61,-40)] NC update sent: target (10,61,-40), from OakDoor (from entry) [ineffective]",
      "    [Piston (2,1,0)] execute block event (type 0, data 5) @block-event (registered at tick 0) [ineffective]",
      "    [Piston (2,1,0)] block event execution ended: unhandled (the push was blocked or exceeded the limit) (registered at tick 0) [ineffective]",
      "  [OakDoor (0,1,0)] player action ended",
      "",
    ].join("\n"),
  )
})

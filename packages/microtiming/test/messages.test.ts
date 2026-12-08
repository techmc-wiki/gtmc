import { describe, expect, it } from "vite-plus/test"

import { renderNode, translate, type NodeBase, type RenderContext } from "../src/wire"

const node: Omit<NodeBase, "kind"> = {
  block: null,
  label: null,
  effective: true,
  eventIds: [[0, 0]],
  children: [],
}
const compact: RenderContext = { lang: "zh", mode: "compact", style: "tree", indexedLabels: false }

describe("renderNode", () => {
  it("prints the returned-state change on a compact direct PP call", () => {
    expect(
      renderNode(
        {
          ...node,
          key: "pp.call",
          kind: "pp.call",
          params: {
            mode: "direct",
            neighborPos: [20, 60, -40],
            neighborState: "minecraft:observer",
            changed: "powered=true",
          },
        },
        { ...compact, placementOffset: [20, 60, -41] },
      ),
    ).toBe("发出 PP 更新（直接调用）：来自 Observer (0,0,1) → 改为 powered=true")
  })

  it("prints a replacement as the start of a motion in compact mode", () => {
    expect(
      renderNode(
        {
          ...node,
          key: "ticker.register",
          kind: "ticker.register",
          params: { list: "pending", replaced: true },
        },
        compact,
      ),
    ).toBe("活塞运动开始")
  })

  it("keeps the player suffix on an unchanged write in full mode", () => {
    expect(
      renderNode(
        {
          ...node,
          key: "world.write",
          kind: "world.write",
          params: {
            before: "minecraft:stone",
            after: "minecraft:stone",
            changed: "",
            player: true,
          },
        },
        { ...compact, mode: "full" },
      ),
    ).toBe("状态未改变 @玩家操作")
  })
})

it("renders the article log panel text in simulation coordinates without indexed labels", () => {
  expect(
    translate(
      {
        ...node,
        key: "update.direction",
        kind: "update.direction",
        block: { pos: [20, 60, -40], type: null },
        indexedLabel: "Observer#1",
        params: { direction: "up", outside: true, changed: "powered=true" },
      },
      "en",
    ),
  ).toBe("up (target outside the simulation) → Block (20,60,-40)")
})

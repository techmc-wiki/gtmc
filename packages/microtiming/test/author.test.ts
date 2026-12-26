import { expect, it } from "vite-plus/test"

import { initSidecar } from "../src/graph/init"
import { loadGraph } from "../src/graph/load"
import { formatSummary } from "../src/graph/summary"
import { parseGraphSidecar } from "../src/import/sidecar"
import { blueprintOf, expectCode } from "./helpers"

const stone = "minecraft:stone"
const door = (block: string, half: string) =>
  `minecraft:${block}_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const blueprint = blueprintOf([
  [[6, 1, 0], "minecraft:note_block[instrument=basedrum,note=0,powered=false]"],
  [[3, 1, 0], "minecraft:lever[face=floor,facing=north,powered=false]"],
  [[0, 2, 0], door("iron", "upper")],
  [[0, 1, 0], door("iron", "lower")],
  [[-3, 2, 0], door("oak", "upper")],
  [[-3, 1, 0], door("oak", "lower")],
  [[-3, 0, 0], stone],
  [[0, 0, 0], stone],
  [[3, 0, 0], stone],
  [[6, 0, 0], stone],
])

it("discovers hand actions in scan order and reports only the iron door's lower half", () => {
  const { sidecar, actions, skipped } = initSidecar(blueprint)
  expect(actions.map(({ id, type, at }) => ({ id, type, at }))).toEqual([
    { id: "door-1", type: "door", at: [-3, 1, 0] },
    { id: "lever-1", type: "lever", at: [3, 1, 0] },
    { id: "note-block-1", type: "note_block", at: [6, 1, 0] },
  ])
  expect(skipped).toEqual([
    { at: [0, 1, 0], state: door("iron", "lower"), reason: "cannot_open_by_hand" },
  ])
  const { graph } = loadGraph(blueprint, parseGraphSidecar(Buffer.from(sidecar)))
  expect(
    graph.edges.filter((edge) => edge.source === graph.defaultRootId).map((edge) => edge.actionId),
  ).toEqual(["door-1", "lever-1", "note-block-1"])
})

it("omits actions and skipped doors outside the selected bounds", () => {
  const { sidecar, skipped } = initSidecar(blueprint, { min: [3, 0, 0], max: [3, 1, 0] })
  expect(JSON.parse(sidecar).actions).toEqual({ "lever-1": { type: "lever", at: [3, 1, 0] } })
  expect(skipped).toEqual([])
})

it("writes an empty action table for a blueprint without interactable blocks", () => {
  const { sidecar, actions, skipped } = initSidecar(blueprintOf([[[2, 5, -1], stone]]))
  expect(JSON.parse(sidecar)).toEqual({
    bounds: { min: [2, 5, -1], max: [2, 5, -1] },
    defaultRoot: "cold",
    actions: {},
    explore: {},
  })
  expect(actions).toEqual([])
  expect(skipped).toEqual([])
})

it("summarizes the lever branch from cold and the property changed at its destination", () => {
  const { sidecar } = initSidecar(blueprint)
  const { graph } = loadGraph(blueprint, parseGraphSidecar(Buffer.from(sidecar)))
  const sections = formatSummary(graph).split(/(?=^\[)/m)
  const cold = sections.find((section) => section.startsWith("[cold]"))
  const lever = sections.find((section) => section.startsWith("[cold.lever-1]"))
  expect(cold?.split("\n")).toContain("  lever-1 -> cold.lever-1, 0 gt")
  expect(lever?.split("\n")).toContain("    (3,1,0) lever powered=false -> powered=true")
})

it("lists every unsupported block with its count and first position", () => {
  const cells = blueprintOf([
    [[0, 0, 0], stone],
    [[1, 0, 0], "minecraft:lava[level=0]"],
    [[2, 0, 0], "minecraft:lava[level=8]"],
    [[1, 2, 0], "example:machine"],
  ])
  expect(expectCode(() => initSidecar(cells), "E_UNSUPPORTED_MECHANISM").details).toEqual({
    blocks: [
      { block: "minecraft:lava", count: 2, at: [1, 0, 0] },
      { block: "example:machine", count: 1, at: [1, 2, 0] },
    ],
  })
})

it("locates an invalid block state", () => {
  const cells = blueprintOf([
    [[0, 0, 0], stone],
    [[1, 0, 0], "minecraft:lever[face=sideways,facing=north,powered=false]"],
  ])
  expect(expectCode(() => initSidecar(cells), "E_IMPORT_FORMAT").details).toMatchObject({
    pos: [1, 0, 0],
    nbtPath: expect.stringContaining("BlockStatePalette"),
  })
})

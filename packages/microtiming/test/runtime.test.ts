import { expect, it } from "vite-plus/test"

import { localSource } from "../src/ponder/publication"
import {
  type RuntimeAnswer,
  type RuntimeCalls,
  type RuntimeMethod,
  type RuntimeRequest,
  type RuntimeResponse,
  startRuntime,
} from "../src/runtime"
import type { Pos } from "../src/wire"
import { blueprintOf, compileGraph } from "./helpers"
import { json, litematic } from "./litematic"

const oakDoor = (half: string) =>
  `minecraft:oak_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const cells: [Pos, string][] = [
  [[0, 0, 0], "minecraft:stone"],
  [[0, 1, 0], oakDoor("lower")],
  [[0, 2, 0], oakDoor("upper")],
  [[2, 0, 0], "minecraft:stone"],
  [[2, 1, 0], "minecraft:stone_button[face=floor,facing=north,powered=false]"],
]
const blueprint = blueprintOf(cells)

/** Sends one request to a fresh worker scope; messages are cloned as a real worker would. */
function ask<M extends RuntimeMethod>(method: M, params: RuntimeCalls[M]["params"]) {
  const posted: RuntimeResponse[] = []
  const scope: Parameters<typeof startRuntime>[0] = {
    postMessage: (message) => void posted.push(structuredClone(message)),
    onmessage: null,
  }
  startRuntime(scope)
  const data = { id: 7, method, params } as RuntimeRequest
  scope.onmessage!(new MessageEvent("message", { data }))
  expect(posted.map(({ id }) => id)).toEqual([7])
  return posted[0]!.answer as RuntimeAnswer<M>
}

function resultOf<M extends RuntimeMethod>(answer: RuntimeAnswer<M>) {
  if ("failure" in answer) throw new Error(answer.failure.message)
  return answer.result
}

it("previews non-air cells even when some blocks cannot be simulated", () => {
  const lava = "minecraft:lava[level=0]"
  const machine = "example:machine[mode=on]"
  const mixed = blueprintOf([
    ...cells,
    [[-1, 0, 0], lava],
    [[1, 0, 0], "minecraft:cave_air"],
    [[1, 1, 0], "minecraft:void_air"],
    [[3, 0, 0], machine],
  ])
  const preview = resultOf(ask("preview", { blueprint: mixed }))
  expect(preview.cells).toEqual([
    { pos: [-1, 0, 0], state: lava },
    ...cells.map(([pos, state]) => ({ pos, state })),
    { pos: [3, 0, 0], state: machine },
  ])
  const init = resultOf(ask("init", { blueprint }))
  expect(preview.actions).toEqual(init.actions.map(({ type, at, state }) => ({ type, at, state })))
})

it("previews offset regions in schematic coordinates and lists even unusable actions", () => {
  const invalid = "minecraft:lever[face=sideways]"
  const iron = oakDoor("lower").replace("oak", "iron")
  const regions = litematic([
    { position: [5, 1, 3], size: [1, 1, 1], palette: [iron], block: () => 0 },
    {
      position: [-2, 4, 6],
      size: [-3, 1, 1],
      palette: ["minecraft:lever[face=floor]", invalid, "minecraft:air"],
      block: (x) => x,
    },
  ])
  const lever = "minecraft:lever[face=floor,facing=north,powered=false]"
  expect(resultOf(ask("preview", { blueprint: regions }))).toEqual({
    bounds: { min: [-4, 1, 3], max: [5, 4, 6] },
    cells: [
      { pos: [-4, 4, 6], state: lever },
      { pos: [-3, 4, 6], state: invalid },
      { pos: [5, 1, 3], state: iron },
    ],
    actions: [
      { type: "door", at: [5, 1, 3], state: iron },
      { type: "lever", at: [-4, 4, 6], state: lever },
      { type: "lever", at: [-3, 4, 6], state: invalid },
    ],
  })
})

it("initializes only the selected box and reports invalid bounds at the sidecar pointer", () => {
  const mixed = blueprintOf([...cells, [[3, 0, 0], "minecraft:lava[level=0]"]])
  expect(ask("init", { blueprint: mixed })).toMatchObject({
    failure: { code: "E_UNSUPPORTED_MECHANISM" },
  })
  const bounds: { min: Pos; max: Pos } = { min: [0, 0, 0], max: [0, 2, 0] }
  const init = resultOf(ask("init", { blueprint: mixed, bounds }))
  expect(JSON.parse(init.sidecar)).toMatchObject({ bounds })
  expect(init.actions.map(({ id }) => id)).toEqual(["door-1"])
  const reversed = { min: bounds.max, max: bounds.min }
  expect(ask("init", { blueprint: mixed, bounds: reversed })).toMatchObject({
    failure: { code: "E_IMPORT_COORDINATE", details: { pointer: "/bounds" } },
  })
})

it("initializes at a placement offset but answers in schematic coordinates", () => {
  const bounds: { min: Pos; max: Pos } = { min: [0, -65, 0], max: [2, 2, 0] }
  expect(ask("init", { blueprint, bounds })).toHaveProperty("failure")
  const placementOffset: Pos = [0, 1, 0]
  const init = resultOf(ask("init", { blueprint, bounds, placementOffset }))
  expect(init.actions).toEqual(resultOf(ask("init", { blueprint })).actions)
  expect(JSON.parse(init.sidecar)).toMatchObject({ bounds, placementOffset })
  resultOf(ask("simulate", { blueprint, sidecar: new TextEncoder().encode(init.sidecar) }))
})

it("plays a graph simulated in memory exactly like its publication", async () => {
  const init = resultOf(ask("init", { blueprint }))
  expect(init.actions.map(({ id }) => id)).toEqual(["door-1", "button-1"])
  const sidecar = new TextEncoder().encode(init.sidecar)
  expect(resultOf(ask("validate", { sidecar }))).toEqual({ mode: "graph" })

  const { graph, summary } = resultOf(ask("simulate", { blueprint, sidecar }))
  const published = compileGraph({ blueprint, sidecar })
  const source = localSource("local", graph)
  const { nodeCells, manifest } = await source.load()
  expect(manifest.defaultRootNodeId).toBe(published.manifest.defaultRootNodeId)
  expect(nodeCells).toEqual(
    new Map(Array.from(published.snapshots, ([id, snapshot]) => [id, snapshot.cells])),
  )
  const doors: string[] = []
  for (const [id, { lower, upper }] of published.runs) {
    const { core, steps, view } = lower
    expect(await source.run(id, "lower")).toEqual({ core, steps, view })
    if (!upper) continue
    doors.push(id)
    expect(await source.run(id, "upper")).toEqual({
      core: upper.core,
      steps: upper.steps,
      view: upper.view,
    })
  }
  expect(doors.length).toBeGreaterThan(0)
  expect(summary).toContain("[cold]")
})

it("plays the only run of an edge for either clicked door half", async () => {
  const pub = compileGraph({
    blueprint,
    sidecar: json({
      bounds: { min: [0, 0, 0], max: [2, 2, 0] },
      defaultRoot: "shut",
      actions: { open: { type: "door", at: [0, 1, 0], half: "upper" } },
      nodes: { shut: { on: { open: { to: "ajar" } } }, ajar: { stop: true } },
    }),
  })
  const source = localSource("local", pub)
  const [id] = Object.keys(pub.manifest.branches)
  expect(await source.run(id!, "upper")).toBe(await source.run(id!, "lower"))
})

it("opens a live interaction with bounds in simulation coordinates, or says what stops it", () => {
  const sidecar = json({
    mode: "live",
    placementOffset: [4, 30, -8],
    bounds: { min: [-1, -2, -3], max: [5, 6, 7] },
  })
  expect(resultOf(ask("validate", { sidecar }))).toEqual({ mode: "live" })
  expect(resultOf(ask("openLive", { blueprint, sidecar }))).toEqual({
    placementOffset: [4, 30, -8],
    bounds: { min: [3, 28, -11], max: [9, 36, -1] },
  })
  const lava = blueprintOf([...cells, [[3, 0, 0], "minecraft:lava[level=0]"]])
  expect(ask("openLive", { blueprint: lava, sidecar })).toMatchObject({
    failure: { code: "E_UNSUPPORTED_MECHANISM" },
  })
})

it("answers an author mistake with its code and pointer", () => {
  expect(ask("validate", { sidecar: json({ mode: "live", seed: "x" }) })).toMatchObject({
    failure: { code: "E_INTERACTION_SCHEMA", details: { pointer: expect.any(String) } },
  })
  const lava = blueprintOf([[[0, 0, 0], "minecraft:lava[level=0]"]])
  expect(ask("init", { blueprint: lava })).toEqual({
    failure: {
      code: "E_UNSUPPORTED_MECHANISM",
      message: "unsupported blocks: minecraft:lava",
      details: { blocks: [{ block: "minecraft:lava", count: 1, at: [0, 0, 0] }] },
    },
  })
})

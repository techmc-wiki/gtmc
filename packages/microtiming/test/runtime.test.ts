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
import { json } from "./litematic"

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

it("validates a live interaction with bounds in simulation coordinates", () => {
  const sidecar = json({
    mode: "live",
    placementOffset: [4, 30, -8],
    bounds: { min: [-1, -2, -3], max: [5, 6, 7] },
  })
  expect(resultOf(ask("validate", { sidecar }))).toEqual({
    mode: "live",
    placementOffset: [4, 30, -8],
    bounds: { min: [3, 28, -11], max: [9, 36, -1] },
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

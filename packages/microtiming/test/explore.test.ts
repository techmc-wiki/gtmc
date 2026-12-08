import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { expect, it } from "vite-plus/test"

import { buildGraph } from "../src/graph/build"
import { loadGraph } from "../src/graph/load"
import { parseSidecar } from "../src/import/sidecar"
import { compile } from "../src/index"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { World } from "../src/world/world"
import { blueprintOf, branchFor, expectCode } from "./helpers"
import { json } from "./litematic"

const observer = (facing: string) => `minecraft:observer[facing=${facing},powered=false]`
const note = "minecraft:note_block[instrument=harp,note=0,powered=false]"
const blueprint = blueprintOf(
  [
    [[0, 0, 1], note],
    [[0, 1, 1], observer("down")],
    [[0, 2, 1], "minecraft:stone"],
    [[0, 2, 0], "minecraft:dropper[facing=east,triggered=false]"],
    [[1, 0, -1], note],
    [[1, 1, -1], observer("down")],
    [[1, 2, -1], "minecraft:stone"],
    [[1, 2, 0], "minecraft:dropper[facing=west,triggered=false]"],
  ],
  [
    [[0, 2, 0], { id: "minecraft:dropper", Items: [{ Slot: 0, id: "minecraft:stone", Count: 1 }] }],
    [[1, 2, 0], { id: "minecraft:dropper", Items: [] }],
  ],
)
const base = {
  bounds: { min: [-2, -1, -2], max: [3, 4, 2] },
  defaultRoot: "cold",
  actions: {
    set: { type: "note_block", at: [0, 0, 1] },
    reset: { type: "note_block", at: [1, 0, -1] },
  },
}
const manual = {
  cold: { on: { reset: { to: "cold" }, set: { to: "cold.set" } } },
  "cold.set": { on: { reset: { to: "cold" }, set: { to: "cold.set" } } },
}

function input(extra: object) {
  return { blueprint, sidecar: json({ ...base, ...extra }) }
}

it("discovers the same latch as the hand-written graph, including both labels and all branch IDs", () => {
  const explored = input({ explore: {} })
  const { graph } = loadGraph(explored)
  const actual = compile(explored)
  const expected = compile(input({ nodes: manual }))
  expect([...graph.labelToNode]).toEqual([
    ["cold", actual.manifest.defaultRootNodeId],
    ["cold.set", branchFor(expected, expected.manifest.defaultRootNodeId, "set").targetNodeId],
  ])
  expect(Object.keys(actual.manifest.branches)).toHaveLength(4)
  expect(actual.manifest).toEqual(expected.manifest)
})

it("filters actions rather than using their order to traverse the graph", () => {
  const { manifest } = compile(input({ explore: { actions: ["set"] } }))
  const cold = manifest.defaultRootNodeId
  const set = compile(input({ explore: { actions: ["set", "reset"] } }))
  expect(Object.keys(manifest.branches)).toHaveLength(2)
  expect(manifest.nodes[cold]).toMatchObject({ on: { set: expect.any(String) } })
  expect(set.manifest).toEqual(compile(input({ explore: { actions: ["reset", "set"] } })).manifest)
})

it("skips a state-invalid action without suppressing an out-of-domain action", () => {
  const extra = { type: "button", at: [0, 0, 1] }
  const actual = compile(input({ explore: {}, actions: { ...base.actions, bad: extra } }))
  expect(actual.manifest.branches).toEqual(compile(input({ explore: {} })).manifest.branches)
  expectCode(
    () =>
      compile(
        input({
          explore: {},
          actions: {
            ...base.actions,
            bad: { ...extra, at: [20, 0, 0] },
          },
        }),
      ),
    "E_ACTION_OUTSIDE",
  )
})

it("rejects mixing authored nodes with exploration", () => {
  const error = expectCode(
    () => compile(input({ explore: {}, nodes: manual })),
    "E_INTERACTION_SCHEMA",
  )
  expect(error.details.pointer).toBe("/nodes")
})

it("rejects exploration with no usable action at the cold root", () => {
  const error = expectCode(
    () =>
      compile(
        input({
          explore: {},
          actions: { press: { type: "button", at: [0, 0, 1] } },
        }),
      ),
    "E_INTERACTION_SCHEMA",
  )
  expect(error.details.pointer).toBe("/defaultRoot")
})

it("publishes a generated state as a stop when its only action removes itself", () => {
  const pub = compile({
    blueprint: blueprintOf([
      [[0, 0, 0], "minecraft:piston[extended=false,facing=up]"],
      [[0, 1, 0], "minecraft:stone"],
      [[0, 2, 0], "minecraft:lever[face=floor,facing=north,powered=false]"],
    ]),
    sidecar: json({ ...base, explore: {}, actions: { flip: { type: "lever", at: [0, 2, 0] } } }),
  })
  const target = branchFor(pub, pub.manifest.defaultRootNodeId, "flip").targetNodeId
  expect(pub.manifest.nodes[target]).toMatchObject({ stop: true })
})

it("bounds a never-quiet observer clock by the per-edge tick limit", () => {
  const a: Pos = [0, 1, 0]
  const b: Pos = [1, 1, 0]
  const click: Pos = [0, 0, 1]
  const sidecar = parseSidecar(
    input({ explore: {}, actions: { click: { type: "note_block", at: click } } }).sidecar,
  )
  const ruleset = createRuleset()
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
  }
  const world = World.restore(ctx, {
    bounds: ctx.bounds,
    placementOffset: ctx.placementOffset,
    gameTime: 0,
    cells: [
      [a, observer("east"), null],
      [b, observer("west"), null],
      [click, note, null],
    ],
    blockTicks: [[a, "minecraft:observer", 1, 0, 0]],
    nextSubTickOrder: 1,
    blockEvents: [],
    tickerActive: [],
    tickerPending: [],
    burnout: [],
  })
  const error = expectCode(() => buildGraph(ctx, sidecar, world), "E_EDGE_TICK_LIMIT")
  expect(error.details.completed).toBe(1200)
})

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url))

function withExploreCli(
  run: (explore: (...args: string[]) => string, file: string) => void,
  data = blueprint,
) {
  const dir = mkdtempSync(path.join(tmpdir(), "litematica-explore-"))
  const bp = path.join(dir, "latch.litematic")
  const file = path.join(dir, "latch.interaction.json")
  try {
    writeFileSync(bp, data)
    run((...args) => {
      const result = spawnSync(
        process.execPath,
        ["--import", "tsx", cli, "explore", "--blueprint", bp, "--interaction", file, ...args],
        { cwd: path.dirname(cli), encoding: "utf8" },
      )
      if (result.status !== 0) throw new Error(result.stderr, { cause: result.error })
      return result.stdout
    }, file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

it("prints the expanded sidecar and writes a byte-identical manifest on recompilation", () => {
  withExploreCli((explore, file) => {
    const options = {
      placementOffset: [0, 64, 0],
      rules: { hopperCounters: true },
      randomSamples: 2,
    }
    const source = input({ explore: {}, ...options })
    writeFileSync(file, source.sidecar)
    const expanded = { ...base, ...options, nodes: manual }
    const printed = explore()
    expect(JSON.parse(printed)).toEqual(expanded)
    expect(readFileSync(file)).toEqual(Buffer.from(source.sidecar))
    explore("--write")
    expect(readFileSync(file, "utf8")).toBe(printed)
    const fromExplore = compile(source)
    const fromFile = compile({ blueprint, sidecar: readFileSync(file) })
    expect(fromFile.objects).toEqual(fromExplore.objects)
  })
})

it("discards every frozen node with --fresh and applies the action filter", () => {
  withExploreCli((explore, file) => {
    writeFileSync(
      file,
      input({
        nodes: {
          cold: { on: { set: { ticks: 1, to: "old" } } },
          old: { stop: true },
        },
      }).sidecar,
    )
    explore("--fresh", "--actions", "set", "--write")
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      ...base,
      nodes: {
        cold: { on: { set: { to: "cold.set" } } },
        "cold.set": { on: { set: { to: "cold.set" } } },
      },
    })
    const fromFile = compile({ blueprint, sidecar: readFileSync(file) })
    expect(fromFile.objects).toEqual(compile(input({ explore: { actions: ["set"] } })).objects)
  })
})

it("keeps an explore sidecar intact when random ticks prevent freezing", () => {
  const at: Pos = [4, 65, 5]
  const data = blueprintOf([
    [at, "minecraft:stone_button[face=floor,facing=north,powered=false]"],
    [[4, 64, 5], "minecraft:stone"],
    [[7, 65, 5], "minecraft:oak_leaves[distance=7,persistent=false,waterlogged=false]"],
  ])
  withExploreCli((explore, file) => {
    const source = json({
      bounds: { min: [2, 63, 2], max: [13, 69, 13] },
      defaultRoot: "cold",
      actions: { press: { type: "button", at } },
      explore: {},
    })
    writeFileSync(file, source)
    expect(() => explore()).toThrow("E_RANDOM_NEEDS_EXPLORE")
    expect(() => explore("--write")).toThrow("E_RANDOM_NEEDS_EXPLORE")
    expect(readFileSync(file)).toEqual(Buffer.from(source))
  }, data)
})

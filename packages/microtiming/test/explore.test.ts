import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { expect, it } from "vite-plus/test"

import { projectGraph } from "../src/artifacts/project"
import { publish } from "../src/artifacts/publish"
import { buildGraph, GRAPH_LIMITS } from "../src/graph/build"
import { checkpointIdentity } from "../src/graph/identity"
import { loadGraph } from "../src/graph/load"
import { parseGraphSidecar, parseSidecar } from "../src/import/sidecar"
import { coldWorld, decodeLitematic, type ActionInput, type Randomness } from "../src/live"
import { createRuleset, Ruleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"
import { blueprintOf, branchFor, compileGraph as compile, expectCode, trackOf } from "./helpers"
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
  const { graph } = loadGraph(explored.blueprint, parseGraphSidecar(explored.sidecar))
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

const removesItself = (doTileDrops: boolean) => ({
  blueprint: blueprintOf([
    [[0, 0, 0], "minecraft:piston[extended=false,facing=up]"],
    [[0, 1, 0], "minecraft:stone"],
    [[0, 2, 0], "minecraft:lever[face=floor,facing=north,powered=false]"],
  ]),
  sidecar: json({
    ...base,
    explore: {},
    gamerules: { doTileDrops },
    actions: { flip: { type: "lever", at: [0, 2, 0] } },
  }),
})

it("publishes a generated state as a stop when its only action removes itself", () => {
  const pub = compile(removesItself(false))
  const target = branchFor(pub, pub.manifest.defaultRootNodeId, "flip").targetNodeId
  expect(pub.manifest.nodes[target]).toMatchObject({ stop: true })
})

it("points at doTileDrops when dropped items keep an edge running", () => {
  const error = expectCode(() => compile(removesItself(true)), "E_EDGE_TICK_LIMIT")
  expect(error.details.hint).toMatch(/doTileDrops/)
})

it.each([false, true])(
  "bounds a running clock under quiet, but matches it at tick zero under auto (explore=%s)",
  (explore) => {
    const a: Pos = [0, 1, 0]
    const b: Pos = [1, 1, 0]
    const click: Pos = [0, 0, 1]
    const sidecar = parseGraphSidecar(
      input({
        actions: { click: { type: "note_block", at: click } },
        ...(explore ? { explore: {} } : { nodes: { cold: { on: { click: { to: "cold" } } } } }),
      }).sidecar,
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
        [[0, 1, 1], "minecraft:stone", null],
      ],
      blockTicks: [[a, "minecraft:observer", 1, 0, 0]],
      fluidTicks: [],
      nextSubTickOrder: 1,
      blockEvents: [],
      tickerActive: [],
      tickerPending: [],
      burnout: [],
    })
    if (explore) {
      const graph = buildGraph(ctx, sidecar, world)
      expect(graph.edges).toHaveLength(1)
      expect(graph.edges[0]).toMatchObject({
        source: graph.defaultRootId,
        target: graph.defaultRootId,
        end: "fixed",
        tracks: { track: { durationGt: 0 } },
      })
      return
    }
    const error = expectCode(() => buildGraph(ctx, sidecar, world), "E_EDGE_TICK_LIMIT")
    expect(error.details.completed).toBe(1200)
  },
)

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

it("rejects summary for a live sidecar at /mode", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "litematica-live-summary-"))
  const bp = path.join(dir, "latch.litematic")
  const file = path.join(dir, "latch.interaction.json")
  try {
    writeFileSync(bp, blueprint)
    writeFileSync(file, json({ mode: "live", bounds: base.bounds }))
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", cli, "summary", "--blueprint", bp, "--interaction", file],
      { cwd: path.dirname(cli), encoding: "utf8" },
    )
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stderr)).toEqual({
      code: "E_INTERACTION_SCHEMA",
      pointer: "/mode",
      message: "E_INTERACTION_SCHEMA: live mode has no branch graph",
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

const clockCells: [Pos, string][] = [
  [[0, 2, -1], "minecraft:lever[face=wall,facing=north,powered=true]"],
  [[0, 2, 0], "minecraft:stone"],
  [[1, 2, 0], "minecraft:redstone_wall_torch[facing=east,lit=false]"],
  [[0, 2, 1], "minecraft:repeater[delay=4,facing=south,locked=false,powered=false]"],
  [[0, 2, 2], "minecraft:redstone_wire[east=side,north=side,power=0,south=none,west=none]"],
  [[1, 2, 2], "minecraft:redstone_wire[east=none,north=side,power=0,south=none,west=side]"],
  [[1, 2, 1], "minecraft:redstone_wire[east=none,north=none,power=0,south=side,west=none]"],
  [[0, 1, 1], "minecraft:stone"],
  [[0, 1, 2], "minecraft:stone"],
  [[1, 1, 2], "minecraft:stone"],
  [[1, 1, 1], "minecraft:stone"],
]
const clockConfig = {
  bounds: { min: [-2, 0, -3], max: [5, 4, 4] },
  defaultRoot: "cold",
  actions: { start: { type: "lever", at: [0, 2, -1] } },
  explore: {},
}
const clockSidecar = json(clockConfig)

it("closes a lever-started clock after one period and freezes identical objects", () => {
  const data = blueprintOf(clockCells)
  const pub = compile({ blueprint: data, sidecar: clockSidecar })
  const { branches, defaultRootNodeId, nodes } = pub.manifest
  const start = branchFor(pub, defaultRootNodeId, "start")
  const cycle = nodes[start.targetNodeId]
  if (!cycle || !("next" in cycle)) throw new Error("expected a cycle node")
  const lap = branches[cycle.next]
  if (!lap) throw new Error("missing cycle branch")
  expect(start.end).toBe("fixed")
  expect(lap.targetNodeId).toBe(start.targetNodeId)
  expect(trackOf(pub, lap).durationGt).toBe(20)
  expect(JSON.stringify(pub.manifest)).not.toContain("maxLaps")
  withExploreCli((explore, file) => {
    writeFileSync(file, clockSidecar)
    explore("--write")
    expect(compile({ blueprint: data, sidecar: readFileSync(file) }).objects).toEqual(pub.objects)
  }, data)
})

function dropperLoop() {
  const dropper: Pos = [2, 2, 0]
  const hopper: Pos = [3, 2, 0]
  return blueprintOf(
    [
      ...clockCells,
      [dropper, "minecraft:dropper[facing=east,triggered=false]"],
      [hopper, "minecraft:hopper[enabled=true,facing=west]"],
    ],
    [
      [
        dropper,
        {
          id: "minecraft:dropper",
          Items: [
            { Slot: 1, id: "minecraft:stone", Count: 1 },
            { Slot: 7, id: "minecraft:granite", Count: 1 },
          ],
        },
      ],
      [hopper, { id: "minecraft:hopper", Items: [], TransferCooldown: 0 }],
    ],
  )
}

function seededDropperDraws(): Randomness {
  const stream = new CheckedRandom(42n)
  return {
    pick(_site, _pos, weights) {
      let draw = stream.nextDouble()
      for (const [i, weight] of weights.entries()) {
        draw -= weight
        if (draw < 0) return i
      }
      return weights.length - 1
    },
    sample() {
      throw new Error("the dropper loop only makes discrete draws")
    },
  }
}

it("keeps clock and hopper frames and checkpoints identical without trace", () => {
  const ruleset = createRuleset()
  const { bounds, placementOffset } = parseSidecar(clockSidecar)
  const ctx = { ruleset, states: new StateTable(ruleset), bounds, placementOffset }
  const data = decodeLitematic(dropperLoop())
  const cold = coldWorld(ctx, data)
  cold.place([1, 3, 0], ctx.states.parse(note))
  const checkpoint = cold.record()
  const on = World.restore(ctx, checkpoint, seededDropperDraws())
  const off = World.restore(ctx, checkpoint, seededDropperDraws(), { trace: false })
  const start: ActionInput = { id: "start", type: "lever", at: [0, 2, -1] }
  expect(off.entry(start)).toEqual({ core: on.entry(start).core, events: [] })
  expect(coldWorld(ctx, data, { trace: false }).entry(start).events).toEqual([])
  const picks = new Set<number>()
  let transfers = 0
  let effects = 0
  for (let tick = 1; tick <= 100; tick++) {
    const frame = on.step()
    effects += frame.core.effects.length
    for (const e of frame.events) {
      if (e.kind === "random.pick") picks.add(e.outcome)
      if (e.kind === "transfer.end" && e.moved) transfers++
    }
    expect(off.step()).toEqual({ core: frame.core, events: [] })
    expect(checkpointIdentity(off.record())).toEqual(checkpointIdentity(on.record()))
  }
  expect(picks).toEqual(new Set([0, 1]))
  expect(transfers).toBeGreaterThan(0)
  expect(effects).toBeGreaterThan(0)
  off.setTrace(true)
  const stop = { ...start, id: "stop" }
  expect(off.entry(stop)).toEqual(on.entry(stop))
})

it("replays a click during a running clock without reusing that tick's event IDs", () => {
  const ruleset = createRuleset()
  const { bounds, placementOffset } = parseSidecar(clockSidecar)
  const ctx = { ruleset, states: new StateTable(ruleset), bounds, placementOffset }
  const start: ActionInput = { id: "start", type: "lever", at: [0, 2, -1] }
  const cold = coldWorld(ctx, decodeLitematic(blueprintOf(clockCells)))
  cold.entry(start)
  const checkpoint = cold.record()
  const run = (world: World) => {
    const first = world.step()
    const tickFrame = world.step()
    expect(world.isQuiet()).toBe(false)
    const click = world.entry({ ...start, id: "stop" })
    expect(click.core.delta).toContainEqual({
      pos: start.at,
      state: "minecraft:lever[face=wall,facing=north,powered=true]",
    })
    expect(tickFrame.events[0]).toMatchObject({ tick: 2, seq: 0 })
    expect(click.events[0]).toMatchObject({
      kind: "action.begin",
      tick: 2,
      seq: tickFrame.events.length,
    })
    const ids = [...tickFrame.events, ...click.events].map(({ tick, seq }) => `${tick}:${seq}`)
    expect(new Set(ids).size).toBe(ids.length)
    return [first, tickFrame, click, world.step(), world.step()]
  }
  expect(run(World.restore(ctx, checkpoint))).toEqual(run(World.restore(ctx, checkpoint)))
})

it("closes a clock that repeatedly draws from a dropper refilled by a hopper", () => {
  const data = dropperLoop()
  const pub = compile({ blueprint: data, sidecar: clockSidecar })
  const { branches, defaultRootNodeId, nodes } = pub.manifest
  const start = branchFor(pub, defaultRootNodeId, "start")
  const initial = nodes[start.targetNodeId]
  if (!initial || !("random" in initial)) throw new Error("expected the initial draw")
  expect(initial.random.map(({ weight }) => weight)).toEqual([0.5, 0.5])
  const seen = new Set<string>()
  let at = start.targetNodeId
  while (!seen.has(at)) {
    seen.add(at)
    const node = nodes[at]
    if (!node || !("random" in node)) throw new Error("expected a random node")
    const branch = branches[node.random[0]?.branch ?? ""]
    if (!branch) throw new Error("missing random branch")
    at = branch.targetNodeId
  }
})

it("builds the dropper loop with seed forks whose distinct outcomes share the seed weights", () => {
  const fixture = {
    blueprint: dropperLoop(),
    sidecar: json({ ...clockConfig, explore: { seeds: 2 } }),
  }
  const sidecar = parseGraphSidecar(fixture.sidecar)
  const { graph, blueprint: decoded } = loadGraph(fixture.blueprint, sidecar)
  const pub = publish(projectGraph(graph, { sidecar, blueprint: decoded }), fixture.blueprint)
  expect(compile(fixture).objects).toEqual(pub.objects)
  const { branches, defaultRootNodeId, nodes } = pub.manifest
  const start = branchFor(pub, defaultRootNodeId, "start")
  expect(start.end).toBe("fixed")
  expect(trackOf(pub, start).durationGt).toBe(0)
  expect(graph.nodes.get(start.targetNodeId)?.decl.kind).toBe("fork")
  for (const [id, node] of graph.nodes) {
    if (id === defaultRootNodeId) continue
    expect(node.decl.kind).toBe("fork")
    const policy = nodes[id]
    if (!policy || !("random" in policy)) throw new Error("expected a published fork")
    const weights = policy.random.map(({ weight }) => weight)
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(1)
    expect(weights.every((weight) => weight === 0.5 || weight === 1)).toBe(true)
    const outcomes = new Set<string>()
    for (const { branch } of policy.random) {
      const edge = branches[branch]
      if (!edge) throw new Error("missing seed branch")
      expect(graph.nodes.get(edge.targetNodeId)?.decl.kind).toBe("fork")
      const track = trackOf(pub, edge)
      expect(track.events.entryFrame[0]).toMatchObject({ kind: "random.seed", seeds: 2 })
      // Seeds that reach the same node by the same changes merge into one branch.
      const key = JSON.stringify([edge.targetNodeId, track.core])
      expect(outcomes.has(key)).toBe(false)
      outcomes.add(key)
    }
  }
}, 15_000)

it("merges every seed of a deterministic clock into one branch per fork", () => {
  const pub = compile({
    blueprint: blueprintOf(clockCells),
    sidecar: json({ ...clockConfig, explore: { seeds: 4 } }),
  })
  for (const node of Object.values(pub.manifest.nodes)) {
    if ("random" in node) expect(node.random.map(({ weight }) => weight)).toEqual([1])
  }
})

it.each([false, true])("locates the filling container when closure fails (quiet=%s)", (quiet) => {
  const click: Pos = [0, 0, 1]
  const container: Pos = [1, 0, 1]
  const ruleset = new Ruleset([
    { id: "minecraft:barrel" },
    {
      id: "minecraft:stone_button",
      action: "button",
      behavior: {
        onUse(w, pos, state) {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
          return "CONSUME"
        },
        scheduledTick(w, pos, state) {
          const count = (w.getInventory(container)?.[0]?.count ?? 0) + 1
          w.writeInventorySlot(container, 0, { id: "minecraft:stone", count, tag: null })
          if (!quiet) {
            w.writeInventorySlot(
              container,
              1,
              count % 2 ? null : { id: "minecraft:dirt", count: 1, tag: null },
            )
            w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
          }
        },
      },
    },
  ])
  const labels = ["cold", ...Array.from({ length: GRAPH_LIMITS.nodes }, (_, i) => `n${i + 1}`)]
  const nodes = Object.fromEntries(
    labels.map((label, i) => [
      label,
      i + 1 === labels.length ? { stop: true } : { on: { fill: { to: labels[i + 1] } } },
    ]),
  )
  const sidecar = parseGraphSidecar(
    input({
      actions: { fill: { type: "button", at: click } },
      ...(quiet ? { nodes } : { explore: {} }),
    }).sidecar,
  )
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
  }
  const world = new World(ctx)
  world.place(
    click,
    ctx.states.parse("minecraft:stone_button[face=floor,facing=north,powered=false]"),
  )
  world.place(container, ctx.states.parse("minecraft:barrel[facing=up,open=false]"))
  world.placeInventory(container, [
    "inventory",
    [{ id: "minecraft:stone", count: 1, tag: null }, null],
  ])
  const error = expectCode(
    () => buildGraph(ctx, sidecar, world),
    quiet ? "E_GRAPH_NODE_LIMIT" : "E_EDGE_TICK_LIMIT",
  )
  const countPath = `cells(${container.join(",")})[2][1][0].count`
  if (quiet) {
    expect(error.details.nearest).toBe("cold")
    expect(error.details.differences).toEqual([`${countPath}: 1 ≠ ${GRAPH_LIMITS.nodes + 1}`])
  } else {
    expect(error.details.changing).toEqual([`${countPath}: 1201 ≠ 1200`])
  }
})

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

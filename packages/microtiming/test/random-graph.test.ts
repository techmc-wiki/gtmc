import { expect, it } from "vite-plus/test"

import { sha256 } from "#sha256"

import { buildGraph } from "../src/graph/build"
import { loadGraph } from "../src/graph/load"
import { parseGraphSidecar } from "../src/import/sidecar"
import { Ruleset, StateTable } from "../src/rules"
import { canonicalJson, type Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"
import { BOUNDS, blueprintOf, branchFor, compileWith, expectCode, trackOf } from "./helpers"
import { json } from "./litematic"

const at: Pos = [4, 65, 5]
const source: Pos = [5, 65, 5]
const leaf: Pos = [8, 65, 5]
const button = "minecraft:stone_button[face=floor,facing=north,powered=false]"
const buttonCells: [Pos, string][] = [
  [at, button],
  [[4, 64, 5], "minecraft:stone"],
]
const leaves = "minecraft:oak_leaves[distance=7,persistent=false,waterlogged=false]"
const actions = { press: { type: "button", at } }
const explore = { defaultRoot: "cold", actions, explore: {} }
const authored = {
  defaultRoot: "cold",
  actions,
  nodes: { cold: { on: { press: { to: "cold" } } } },
}

const barrel: Pos = [6, 65, 5]
const dropperCells: [Pos, string][] = [
  ...buttonCells,
  [source, "minecraft:dropper[facing=east,triggered=false]"],
  [barrel, "minecraft:barrel[facing=up,open=false]"],
]

it.each(["minecraft:granite", "minecraft:stone"])(
  "cuts before the dropper tick and preserves the two inventory-slot outcomes (%s)",
  (item) => {
    const pub = compileWith(dropperCells, explore, [
      [barrel, {}],
      [
        source,
        {
          Items: [
            { Slot: 1, id: "minecraft:stone", Count: 1 },
            { Slot: 7, id: item, Count: 1 },
          ],
        },
      ],
    ])
    const action = branchFor(pub, pub.manifest.defaultRootNodeId, "press")
    expect(action.end).toBe("random")
    expect(trackOf(pub, action).durationGt).toBe(3)
    const node = pub.manifest.nodes[action.targetNodeId]
    if (!node || !("random" in node)) throw new Error("expected a random policy")
    expect(node.random.map((outcome) => outcome.weight)).toEqual([0.5, 0.5])
    const targets = []
    for (const [i, { branch }] of node.random.entries()) {
      const outcome = pub.manifest.branches[branch]
      if (!outcome) throw new Error("missing random branch")
      expect(outcome.end).toBe("quiet")
      const track = trackOf(pub, outcome)
      expect(track.durationGt).toBe(17)
      expect(track.events.entryFrame).toEqual([])
      expect(track.events.frames[0]?.find((event) => event.kind === "dispense")?.slot).toBe(
        [1, 7][i],
      )
      targets.push(outcome.targetNodeId)
    }
    expect(new Set(targets).size).toBe(2)
  },
)

it("rejects a random draw in an authored graph", () => {
  expectCode(
    () =>
      compileWith(dropperCells, authored, [
        [barrel, {}],
        [
          source,
          {
            Items: [
              { Slot: 1, id: "minecraft:stone", Count: 1 },
              { Slot: 7, id: "minecraft:granite", Count: 1 },
            ],
          },
        ],
      ]),
    "E_RANDOM_NEEDS_EXPLORE",
  )
})

it("branches a quiet leaf's decay into its loot outcomes without changing the wait", () => {
  const pub = compileWith([...buttonCells, [leaf, leaves]], {
    ...explore,
    gamerules: { doTileDrops: true },
  })
  const { nodes, branches, defaultRootNodeId } = pub.manifest
  const cold = nodes[defaultRootNodeId]
  if (!cold || !("on" in cold) || !cold.randomTicks) throw new Error("expected random ticks")
  expect(cold.randomTicks.waitGt).toBe(Math.round(4096 / 3))
  const [tick] = cold.randomTicks.branches
  if (!tick) throw new Error("missing leaf branch")
  const noDrop = [0.05, 0.02, 0.005].reduce(
    (weight, p) => weight * (1 - Math.ceil(p * 2 ** 24) / 2 ** 24),
    1,
  )
  expect(tick.weight).toBeCloseTo(noDrop, 14)
  const spawnEvents = cold.randomTicks.branches.flatMap(({ branch }) => {
    const outcome = branches[branch]
    if (!outcome) throw new Error("missing loot outcome")
    return trackOf(pub, outcome).events.frames[0]?.filter((e) => e.kind === "entity.spawn") ?? []
  })
  expect(new Set(spawnEvents.map((e) => e.item?.id))).toEqual(
    new Set(["minecraft:oak_sapling", "minecraft:stick", "minecraft:apple"]),
  )
  const branch = branches[tick.branch]
  if (!branch) throw new Error("missing leaf branch track")
  expect(branch.end).toBe("quiet")
  const { core, events, durationGt } = trackOf(pub, branch)
  expect(durationGt).toBe(1)
  expect(core.frames[0]?.delta).toEqual([{ pos: leaf, state: null }])
  expect(events.frames[0]?.map((event) => event.kind)).toContain("randomTick.begin")
  expect(nodes[branch.targetNodeId]).not.toHaveProperty("randomTicks.branches")
  expectCode(
    () => compileWith([...buttonCells, [leaf, leaves]], authored),
    "E_RANDOM_NEEDS_EXPLORE",
  )
})

it.each([
  [{ gamerules: { randomTickSpeed: 6 } }, Math.round(4096 / 6)],
  [{ gamerules: { randomTickSpeed: 0 } }, undefined],
  [{ rules: { leavesNoDecay: true } }, undefined],
])("scales or disables quiet random ticks with %j", (settings, waitGt) => {
  const pub = compileWith([...buttonCells, [leaf, leaves]], { ...explore, ...settings })
  const cold = pub.manifest.nodes[pub.manifest.defaultRootNodeId]
  expect(cold && "on" in cold ? cold.randomTicks?.waitGt : null).toBe(waitGt)
})

it.each([
  [{}, true],
  [{ lightLevel: 9 }, true],
  [{ lightLevel: 8 }, false],
])("lets a sapling grow on a random tick with %j", (settings, grows) => {
  const sapling: [Pos, string][] = [
    [leaf, "minecraft:oak_sapling[stage=0]"],
    [[8, 64, 5], "minecraft:dirt"],
  ]
  const pub = compileWith([...buttonCells, ...sapling], { ...explore, ...settings })
  const cold = pub.manifest.nodes[pub.manifest.defaultRootNodeId]
  expect(cold && "on" in cold && cold.randomTicks !== undefined).toBe(grows)
})

it("merges same-target outcomes with the same core even when draw events differ", () => {
  const ruleset = new Ruleset([
    {
      id: "minecraft:stone_button",
      action: "button",
      behavior: {
        onUse(w, pos, state) {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
          return "CONSUME"
        },
        scheduledTick(w, pos) {
          w.pick("boneMeal", pos, [0.25, 0.75])
        },
      },
    },
  ])
  const sidecar = parseGraphSidecar(json({ bounds: BOUNDS, ...explore }))
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: BOUNDS,
    placementOffset: sidecar.placementOffset,
  }
  const world = new World(ctx)
  world.place(at, ctx.states.parse(button))
  const graph = buildGraph(ctx, sidecar, world)
  const random = graph.nodes.get(graph.labelToNode.get("cold.press") ?? "")
  if (!random || random.decl.kind !== "random") throw new Error("expected a random node")
  const [branch] = random.decl.branches
  if (!branch) throw new Error("missing merged outcome")
  expect(random.decl.branches).toEqual([{ branch: branch.branch, weight: 1 }])
  const edge = graph.edges.find((e) => e.source === random.id)
  if (!edge || !("track" in edge.tracks)) throw new Error("missing merged track")
  expect(edge.target).toBe(graph.defaultRootId)
  expect(
    edge.tracks.track.events.frames[0]?.find((event) => event.kind === "random.pick")?.outcome,
  ).toBe(0)
})

it("orders choices by pick prefix and seeds each stream from the random checkpoint", () => {
  const note = "minecraft:note_block[instrument=harp,note=0,powered=false]"
  const ruleset = new Ruleset([
    { id: "minecraft:note_block" },
    {
      id: "minecraft:stone_button",
      action: "button",
      behavior: {
        onUse(w, pos, state) {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
          return "CONSUME"
        },
        scheduledTick(w, pos) {
          const a = w.sample("tree", pos).nextInt(8)
          const pick = w.pick("boneMeal", pos, [0.25, 0.75])
          const b = w.sample("tree", pos).nextInt(8)
          const state = w.getState(source)
          w.setBlockState(source, w.states.with(state, "note", String(1 + a + 8 * pick)), 19)
          w.setBlockState(source, w.states.with(state, "note", String(17 + b)), 19)
          w.removeBlock(pos, false)
        },
      },
    },
  ])
  const sidecar = parseGraphSidecar(json({ bounds: BOUNDS, ...explore, randomSamples: 2 }))
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: BOUNDS,
    placementOffset: sidecar.placementOffset,
  }
  const world = new World(ctx)
  world.place(at, ctx.states.parse(button))
  world.place(source, ctx.states.parse(note))
  const graph = buildGraph(ctx, sidecar, world)
  const random = graph.nodes.get(graph.labelToNode.get("cold.press") ?? "")
  if (!random || random.decl.kind !== "random") throw new Error("expected a random node")
  const expected = []
  for (const pick of [0, 1]) {
    for (const sample of [0, 1]) {
      const notes = [0, 1].map((stream) => {
        const digest = sha256(canonicalJson([random.id, sample, stream]))
        return new CheckedRandom(BigInt(`0x${digest.slice(0, 16)}`)).nextInt(8)
      })
      expected.push({
        pick,
        sample,
        weight: pick === 0 ? 0.125 : 0.375,
        notes: [1 + notes[0]! + 8 * pick, 17 + notes[1]!],
      })
    }
  }
  const outcomes = graph.edges.filter((edge) => edge.source === random.id)
  expect(random.decl.branches.map(({ weight }) => weight)).toEqual(
    expected.map(({ weight }) => weight),
  )
  expect(new Set(outcomes.map((edge) => edge.target)).size).toBe(1)
  for (const [i, outcome] of expected.entries()) {
    const edge = outcomes[i]
    if (!edge || !("track" in edge.tracks)) throw new Error("missing sample track")
    expect(edge.id).toBe(
      sha256(
        canonicalJson(["edge-v1", random.id, null, ["random", [outcome.pick], outcome.sample]]),
      ),
    )
    const track = edge.tracks.track
    const events = track.events.frames[0] ?? []
    expect(
      events.flatMap((event) => (event.kind === "random.sample" ? [event.sample] : [])),
    ).toEqual([outcome.sample, outcome.sample])
    expect(
      events.flatMap((event) =>
        event.kind === "world.write" && event.after.state?.startsWith("minecraft:note_block")
          ? [event.after.state]
          : [],
      ),
    ).toEqual(
      outcome.notes.map(
        (value) => `minecraft:note_block[instrument=harp,note=${value},powered=false]`,
      ),
    )
  }
})

it("uses seed draws for bone meal without cutting or enumerating the dispenser tick", () => {
  const sapling: Pos = [6, 65, 5]
  const blueprint = blueprintOf(
    [
      ...buttonCells,
      [source, "minecraft:dispenser[facing=east,triggered=false]"],
      [sapling, "minecraft:birch_sapling[stage=1]"],
      [[6, 64, 5], "minecraft:dirt"],
    ],
    [[source, { Items: [{ Slot: 0, id: "minecraft:bone_meal", Count: 1 }] }]],
  )
  const sidecar = json({
    ...explore,
    bounds: { min: BOUNDS.min, max: [13, 78, 13] },
    explore: { seeds: 4 },
  })
  const { graph } = loadGraph(blueprint, parseGraphSidecar(sidecar))
  const fork = graph.labelToNode.get("cold.press")
  expect(graph.nodes.get(fork ?? "")?.decl.kind).toBe("fork")
  expect([...graph.nodes.values()].every((node) => node.decl.kind !== "random")).toBe(true)
  const grew = new Set<boolean>()
  for (const edge of graph.edges) {
    if (edge.source !== fork) continue
    expect(edge.end).toBe("quiet")
    const target = graph.nodes.get(edge.target)
    if (!target) throw new Error("missing seed target")
    grew.add(target.cells.some(({ state }) => state?.startsWith("minecraft:birch_log")))
  }
  expect(grew).toEqual(new Set([false, true]))
})

it("runs each candidate with each seed and merges identical random tick tracks", () => {
  const otherLeaf: Pos = [8, 65, 7]
  const pub = compileWith([...buttonCells, [leaf, leaves], [otherLeaf, leaves]], {
    ...explore,
    explore: { seeds: 2 },
  })
  const { nodes, branches, defaultRootNodeId } = pub.manifest
  const cold = nodes[defaultRootNodeId]
  if (!cold || !("on" in cold) || !cold.randomTicks) throw new Error("expected random ticks")
  expect(cold.randomTicks.waitGt).toBe(Math.round(4096 / 6))
  expect(cold.randomTicks.branches).toEqual(
    [leaf, otherLeaf].map((pos) => ({
      branch: sha256(
        canonicalJson(["edge-v1", defaultRootNodeId, null, ["randomTick", pos, "seed", 0]]),
      ),
      weight: 0.5,
    })),
  )
  for (const [i, { branch }] of cold.randomTicks.branches.entries()) {
    const edge = branches[branch]
    if (!edge) throw new Error("missing random tick branch")
    const { core, events, durationGt } = trackOf(pub, edge)
    expect(durationGt).toBe(1)
    expect(events.entryFrame[0]).toMatchObject({ kind: "random.seed", seed: 0, seeds: 2 })
    expect(core.frames[0]?.delta).toEqual([{ pos: [leaf, otherLeaf][i], state: null }])
  }
})

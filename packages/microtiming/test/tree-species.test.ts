import { expect, it } from "vite-plus/test"

import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"
import { expectCode } from "./helpers"

const BASE: Pos = [0, 0, 0]
const CASES = [
  {
    species: "spruce",
    seed: 0n,
    range: [5, 8],
    rows: [
      [8, 1],
      [7, 5],
      [6, 1],
      [5, 4],
      [4, 20],
      [3, 4],
      [2, 20],
      [1, 44],
    ],
  },
  {
    species: "jungle",
    seed: 42n,
    range: [4, 12],
    rows: [
      [12, 5],
      [11, 6],
      [10, 21],
      [9, 22],
    ],
  },
  {
    species: "acacia",
    seed: 42n,
    range: [5, 9],
    rows: [
      [6, 43],
      [7, 13],
      [6, 4],
      [7, 6],
    ],
  },
] as const

function world(species: (typeof CASES)[number]["species"], seed: bigint) {
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const w = new World(
    {
      ruleset,
      states,
      bounds: { min: [-8, -2, -8], max: [8, 16, 8] },
      placementOffset: BASE,
    },
    {
      pick() {
        throw new Error("unexpected enumerated draw")
      },
      sample: () => Object.assign(new CheckedRandom(seed), { sample: 0, samples: 1 }),
    },
  )
  w.place([0, -1, 0], states.parse("minecraft:dirt"))
  w.place(BASE, states.parse(`minecraft:${species}_sapling[stage=1]`))
  return w
}

it.each(CASES)(
  "grows a $species trunk and canopy in vanilla order",
  ({ species, seed, range, rows }) => {
    const w = world(species, seed)
    const log = `minecraft:${species}_log[axis=y]`
    const leaf = `minecraft:${species}_leaves[distance=7,persistent=false,waterlogged=false]`
    const logs: Pos[] = []
    const canopy: [y: number, count: number][] = []
    for (const event of w.step([BASE]).events) {
      if (event.kind !== "world.write" || event.targetPos === null) continue
      if (event.after.state === log) logs.push(event.targetPos)
      if (event.after.state === leaf) {
        const y = event.targetPos[1]
        const row = canopy.at(-1)
        if (row?.[0] === y) row[1]++
        else canopy.push([y, 1])
      }
    }
    const height = 1 + Math.max(...logs.map((pos) => pos[1]))
    expect(height).toBeGreaterThanOrEqual(range[0])
    expect(height).toBeLessThanOrEqual(range[1])
    expect(w.getState(BASE)).toBe(w.states.parse(log))
    if (species === "acacia") {
      expect(logs).toEqual([
        [0, 0, 0],
        [0, 1, 0],
        [0, 2, 0],
        [0, 3, 0],
        [0, 4, 0],
        [0, 5, 0],
        [0, 6, 1],
        [-1, 5, 0],
        [-2, 6, 0],
      ])
    } else {
      expect(logs).toEqual(Array.from({ length: height }, (_, y) => [0, y, 0]))
    }
    expect(canopy).toEqual(rows)
  },
)

it.each(CASES)("keeps the $species sapling when the trunk is blocked", ({ species, seed }) => {
  const w = world(species, seed)
  const sapling = w.getState(BASE)
  const stone = w.states.parse("minecraft:stone")
  const blocker: Pos = [0, 1, 0]
  w.place(blocker, stone)
  w.step([BASE])
  expect(w.getState(BASE)).toBe(sapling)
  expect(w.getState(blocker)).toBe(stone)
})

it.each(["spruce", "jungle"] as const)("rejects a 2x2 %s at mixed stages", (species) => {
  const w = world(species, 0n)
  const sapling = w.states.parse(`minecraft:${species}_sapling[stage=0]`)
  for (const [x, z] of [
    [-1, -1],
    [0, -1],
    [-1, 0],
  ]) {
    w.place([x, -1, z], w.states.parse("minecraft:dirt"))
    w.place([x, 0, z], sapling)
  }
  const error = expectCode(() => w.step([BASE]), "E_UNSUPPORTED_MECHANISM")
  expect(error.message).toBe("E_UNSUPPORTED_MECHANISM: large tree")
  expect(error.details).toEqual({ pos: BASE })
})

it.each(CASES)("grows $species next to a flower", ({ species, seed }) => {
  const w = world(species, seed)
  w.place(
    [1, 0, 0],
    w.states.parse(
      "minecraft:flowering_azalea_leaves[distance=7,persistent=true,waterlogged=false]",
    ),
  )
  w.step([BASE])
  expect(w.states.typeOf(w.getState(BASE)).id).toBe(`minecraft:${species}_log`)
})

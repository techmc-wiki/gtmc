import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import { boneMeal } from "../src/rules/sapling"
import type { Pos, TraceEvent } from "../src/wire"
import { samePos } from "../src/world/geometry"
import { CheckedRandom } from "../src/world/random"
import { World } from "../src/world/world"
import { blueprintOf, expectCode } from "./helpers"

const BASE: Pos = [5, 65, 5]
const GROUND: Pos = [5, 64, 5]
const BOUNDS = { min: [0, 63, 0], max: [11, 79, 11] } satisfies { min: Pos; max: Pos }
const OBSERVER: Pos = [4, 65, 5]
const CANOPY_OBSERVER: Pos = [8, 68, 5]
const WATCHING_BASE = "minecraft:observer[facing=east,powered=false]"

type Species = "oak" | "birch"
type Write = [Pos | null, string | null, number]

function loadWorld(cells: [Pos, string][], seed: bigint, mealOutcome?: 0 | 1) {
  const ruleset = createRuleset()
  const ctx = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: BOUNDS,
    placementOffset: [0, 0, 0] satisfies Pos,
  }
  const cold = coldWorld(ctx, decodeLitematic(blueprintOf(cells)))
  return World.restore(ctx, cold.record(), {
    pick() {
      if (mealOutcome === undefined) throw new Error("unexpected enumerated draw")
      return mealOutcome
    },
    sample: () => Object.assign(new CheckedRandom(seed), { sample: 0, samples: 1 }),
  })
}

function writes(events: readonly TraceEvent[]): Write[] {
  return events.flatMap((event): Write[] =>
    event.kind === "world.write" ? [[event.targetPos, event.after.state, event.flags]] : [],
  )
}

function placeTree(species: Species, seed: bigint, extra: [Pos, string][] = []) {
  const world = loadWorld(
    [[GROUND, "minecraft:dirt"], [BASE, `minecraft:${species}_sapling[stage=1]`], ...extra],
    seed,
  )
  return world.step([BASE])
}

function canopyWrites(
  species: Species,
  logs: readonly [Pos, "x" | "y" | "z"][],
  rows: readonly { center: Pos; radius: number; corners: string }[],
  distanceWrites: string,
): Write[] {
  const expected: Write[] = [[BASE, null, 4]]
  const filled = new Set<string>()
  for (const [[x, y, z], axis] of logs) {
    expected.push([[5 + x, 65 + y, 5 + z], `minecraft:${species}_log[axis=${axis}]`, 19])
    filled.add(`${x},${y},${z}`)
  }
  for (const {
    center: [dx, y, dz],
    radius,
    corners,
  } of rows) {
    let corner = 0
    for (let x = -radius; x <= radius; x++) {
      for (let z = -radius; z <= radius; z++) {
        if (Math.abs(x) === radius && Math.abs(z) === radius && corners[corner++] === "0") {
          continue
        }
        const key = `${dx + x},${y},${dz + z}`
        if (filled.has(key)) continue
        filled.add(key)
        expected.push([
          [5 + dx + x, 65 + y, 5 + dz + z],
          `minecraft:${species}_leaves[distance=7,persistent=false,waterlogged=false]`,
          19,
        ])
      }
    }
  }
  // The fixture encodes distance, absolute X, relative Y, absolute Z, in write order.
  // These values were derived with java.util.HashSet and the vanilla distance-frontier rules.
  for (const cell of distanceWrites.trim().split(/\s+/)) {
    expected.push([
      [Number(cell[1]), 65 + Number(cell[2]), Number(cell[3])],
      `minecraft:${species}_leaves[distance=${cell[0]},persistent=false,waterlogged=false]`,
      19,
    ])
  }
  return expected
}

it.each([
  // Seed 1: oak choice 5, height draws 1/0 (height 5), then corners 0000 1110 0101 1111.
  {
    species: "oak",
    seed: 1n,
    height: 5,
    corners: ["0000", "1110", "0101", "1111"],
    distances: `
      1555 1544 1445 1534 1435 1546 1645 1524 1425 1536 1635 1526 1625 2554 2455 2533
      2434 2335 2556 2655 2534 2435 2634 2436 2536 2635 2537 2636 2735 2444 2644 2446
      2523 2424 2325 2524 2425 2624 2426 2526 2625 2527 2626 2725 3433 3334 3633 3336
      3634 3436 3734 3437 3537 3636 3735 3637 3736 3444 3423 3324 3523 3424 3325 3644
      3446 3623 3326 3624 3426 3724 3427 3527 3626 3725 3627 3726 4323 4423 4324 4623
      4326 4337 4734 4437 4723 4327 4724 4427 4637 4736 4627 4737 4726 4727 5723 5327
      5737 5727`,
  },
  // Seed 42: no birch choice draw, height draws 2/0 (height 7), then 1001 0110 1000 0101.
  {
    species: "birch",
    seed: 42n,
    height: 7,
    corners: ["0000", "0110", "1000", "0101"],
    distances: `
      1575 1564 1465 1554 1455 1566 1665 1544 1445 1556 1655 1546 1645 2574 2475 2553
      2454 2355 2576 2675 2554 2455 2654 2456 2556 2655 2557 2656 2755 2664 2466 2543
      2444 2345 2544 2445 2644 2446 2546 2645 2547 2646 2745 3453 3354 3653 3356 3654
      3456 3754 3457 3557 3656 3755 3657 3756 3443 3344 3543 3444 3345 3664 3466 3643
      3346 3644 3446 3744 3447 3547 3646 3745 3647 3746 4353 4443 4344 4643 4346 4754
      4457 4347 4744 4447 4657 4756 4647 4746 4747 5347 5747`,
  },
] satisfies {
  species: Species
  seed: bigint
  height: number
  corners: string[]
  distances: string
}[])(
  "writes a straight $species in vanilla placement and frontier order",
  ({ species, seed, height, corners, distances }) => {
    const logs = Array.from({ length: height }, (_, y): [Pos, "y"] => [[0, y, 0], "y"])
    const rows = corners.map((bits, i) => ({
      center: [0, height - i, 0] satisfies Pos,
      radius: i < 2 ? 1 : 2,
      corners: bits,
    }))
    expect(writes(placeTree(species, seed).events)).toEqual(
      canopyWrites(species, logs, rows, distances),
    )
  },
)

it("writes a fancy oak trunk, lateral branch and overlapping crowns in vanilla order", () => {
  // Seed 0: choice 0, height draws 4/0 (height 7). Layer 4 draws 0.6063452/0.6374174,
  // giving crown (-2,3,-1) attached at Y+2; layer 3 draws 0.30905056/0.550437,
  // giving crown (0,2,-1) attached at Y+1, too low to keep. The main crown starts at Y+4.
  const logs: [Pos, "x" | "y" | "z"][] = [
    [[0, 0, 0], "y"],
    [[0, 1, 0], "y"],
    [[0, 2, 0], "y"],
    [[0, 3, 0], "y"],
    [[0, 4, 0], "y"],
    [[0, 5, 0], "y"],
    [[-1, 3, 0], "x"],
    [[-2, 3, -1], "x"],
  ]
  // The round foliage masks are a radius-1 cross and a radius-2 square minus corners.
  const rows = (
    [
      [0, 4, 0],
      [-2, 3, -1],
    ] satisfies Pos[]
  ).flatMap(([x, y, z]) =>
    [1, 2, 2, 2, 1].map((radius, i) => ({
      center: [x, y + 4 - i, z] satisfies Pos,
      radius,
      corners: "0000",
    })),
  )
  const distances = `
    1344 1333 1234 1565 1554 1455 1335 1434 1544 1445 1556 1655 1546 1645 2354 2343
    2244 2575 2564 2465 2553 2454 2355 2345 2444 2543 2566 2665 2544 2654 2445 2456
    2446 2546 2557 2656 2645 2755 3353 3254 3574 3475 3453 3255 3355 3454 3576 3675
    3653 3356 3754 3457 3657 3756 3364 3342 3243 3144 3585 3563 3464 3365 3443 3245
    3664 3466 3543 3444 3345 3346 3567 3666 3765 3446 4573 4474 4375 4452 4155 4453
    4255 4674 4476 4256 4356 4577 4676 4775 4363 4264 4242 4143 4584 4485 4463 4265
    4365 4464 4442 4145 4443 4245 4586 4685 4663 4366 4246 4346 4764 4467 4667 4766
    4352 4253 4154 4374 5673 5376 5256 5774 5477 5677 5776 5362 5263 5164 5462 5165
    5463 5265 5442 5145 5266 5366 5246 5373 5274 5252 5153 5473 5374 5352 5154 6266
    6262 6163 6462 6165 6473`
  expect(writes(placeTree("oak", 0n).events)).toEqual(canopyWrites("oak", logs, rows, distances))
})

it("advances the sapling stage with PP and schedules its observer", () => {
  const world = loadWorld(
    [
      [GROUND, "minecraft:dirt"],
      [BASE, "minecraft:oak_sapling[stage=0]"],
      [OBSERVER, WATCHING_BASE],
    ],
    1n,
  )
  expect(world.randomTickCandidates()).toEqual([{ pos: BASE, chance: 3 / 4096 / 7 }])
  const { events } = world.step([BASE])
  expect(writes(events)).toEqual([[BASE, "minecraft:oak_sapling[stage=1]", 4]])
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: "tileTick.enqueue",
      targetPos: OBSERVER,
      delay: 2,
    }),
  )
})

it("sends PP from sapling removal and the tree boundary, but not from flag-19 writes", () => {
  const { events } = placeTree("oak", 1n, [
    [OBSERVER, WATCHING_BASE],
    [CANOPY_OBSERVER, "minecraft:observer[facing=west,powered=false]"],
  ])
  const toObservers = events.flatMap((event) => {
    if (event.kind !== "pp.call" || !event.targetPos) return []
    if (!samePos(event.targetPos, OBSERVER) && !samePos(event.targetPos, CANOPY_OBSERVER)) return []
    return [[event.targetPos, event.mode, event.neighborState]]
  })
  expect(toObservers).toEqual([
    [OBSERVER, "queued", "minecraft:air"],
    [OBSERVER, "direct", "minecraft:oak_log[axis=y]"],
    [
      CANOPY_OBSERVER,
      "direct",
      "minecraft:oak_leaves[distance=3,persistent=false,waterlogged=false]",
    ],
  ])
  expect(
    events
      .filter((e) => e.kind === "tileTick.enqueue" && e.item.block === "minecraft:observer")
      .map((e) => e.targetPos),
  ).toEqual([OBSERVER, CANOPY_OBSERVER])
})

it("restores the original sapling on clearance failure without undoing removal notifications", () => {
  const { events } = placeTree("oak", 1n, [
    [OBSERVER, WATCHING_BASE],
    [[5, 67, 5], "minecraft:stone"],
  ])
  expect(writes(events)).toEqual([
    [BASE, null, 4],
    [BASE, "minecraft:oak_sapling[stage=1]", 4],
  ])
  expect(events.filter((e) => e.kind === "tileTick.enqueue").map((e) => e.targetPos)).toEqual([
    OBSERVER,
  ])
})

it("rejects bee-nest variants for a flower in a corner of the 5×3×5 scan", () => {
  expectCode(
    () =>
      placeTree("birch", 42n, [
        [
          [7, 66, 7],
          "minecraft:flowering_azalea_leaves[distance=7,persistent=true,waterlogged=false]",
        ],
      ]),
    "E_UNSUPPORTED_MECHANISM",
  )
})

it.each([0, 1] as const)("consumes bone meal on saplings with roll outcome %s", (outcome) => {
  const world = loadWorld(
    [
      [GROUND, "minecraft:dirt"],
      [BASE, "minecraft:birch_sapling[stage=0]"],
      [[8, 65, 5], "minecraft:moss_block"],
    ],
    42n,
    outcome,
  )
  expect(boneMeal(world, GROUND)).toBe(false)
  expectCode(() => boneMeal(world, [8, 65, 5]), "E_UNSUPPORTED_MECHANISM")
  expect(boneMeal(world, BASE)).toBe(true)
  const { events } = world.entry(null)
  expect(writes(events)).toEqual(
    outcome === 1 ? [[BASE, "minecraft:birch_sapling[stage=1]", 4]] : [],
  )
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: "random.pick",
      site: "boneMeal",
      weights: [9227468 / 2 ** 24, 7549748 / 2 ** 24],
      outcome,
    }),
  )
})

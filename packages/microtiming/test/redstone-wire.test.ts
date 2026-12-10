import { describe, expect, it } from "vite-plus/test"

import { hashedCenters } from "../src/rules/redstone-wire"
import type { Change, Pos, TraceEvent } from "../src/wire"
import { branchFor, compileWith, expectCode, runs, steps, trackOf } from "./helpers"

const STONE = "minecraft:stone"
const LEVER = "minecraft:lever[face=floor,facing=north,powered=false]"
const LAMP = "minecraft:redstone_lamp[lit=false]"
const wire = (e: string, n: string, s: string, w: string, power = 0) =>
  `minecraft:redstone_wire[east=${e},north=${n},power=${power},south=${s},west=${w}]`
const EAST_WEST = wire("side", "none", "none", "side")
const L: Pos = [4, 65, 5]
const toggle = {
  defaultRoot: "off",
  actions: { flip: { type: "lever", at: L } },
  nodes: { off: { on: { flip: { to: "on" } } }, on: { on: { flip: { to: "off" } } } },
}

/** A lever at x=4 and a row of cells along x at y=65, z=5, each standing on stone. */
const row = (cells: [Pos, string][]): [Pos, string][] => [
  [L, LEVER],
  ...cells,
  ...[L, ...cells.map(([p]) => p)]
    .filter((p) => p[1] === 65)
    .map((p): [Pos, string] => [[p[0], 64, p[2]], STONE]),
]

/** Every cell's state after the track, keyed by `x,y,z`. */
function settled(track: ReturnType<typeof trackOf>): Map<string, Change["state"]> {
  const out = new Map<string, Change["state"]>()
  for (const frame of [track.core.entryFrame, ...track.core.frames]) {
    for (const change of frame.delta) out.set(change.pos.join(), change.state)
  }
  return out
}

const powerAt = (cells: Map<string, Change["state"]>, p: Pos) =>
  Number(/power=(\d+)/.exec(cells.get(p.join()) ?? "power=0")![1])

const firstResponse = (frame: TraceEvent[], p: Pos) =>
  frame.find((e) => e.kind === "nc.respond.begin" && e.targetPos?.join() === p.join())!

describe("redstone wire line", () => {
  const sideLamp: Pos = [6, 65, 6]
  const endLamp: Pos = [9, 65, 5]
  const pub = compileWith(
    [
      ...row([
        [[5, 65, 5], EAST_WEST],
        [[6, 65, 5], EAST_WEST],
        [[7, 65, 5], EAST_WEST],
        [[8, 65, 5], EAST_WEST],
        [endLamp, LAMP],
      ]),
      [sideLamp, LAMP],
    ],
    toggle,
  )
  const off = pub.manifest.defaultRootNodeId
  const on = trackOf(pub, branchFor(pub, off, "flip"))

  it("loses one level per wire and powers only what it points into", () => {
    const cells = settled(on)
    expect([5, 6, 7, 8].map((x) => powerAt(cells, [x, 65, 5]))).toEqual([15, 14, 13, 12])
    expect(cells.get(endLamp.join())).toBe("minecraft:redstone_lamp[lit=true]")
    expect(cells.has(sideLamp.join())).toBe(false)
  })

  it("writes its power, then notifies seven centers in HashSet order", () => {
    const frame = on.events.entryFrame
    // Buckets of `(y + 31z) * 31 + x` mod 16 around (5,65,5): up, north, west → 8; self → 9;
    // down, south, east → 10. Equal buckets keep insertion order (self, then Direction.values()).
    expect(runs(steps(frame, firstResponse(frame, [5, 65, 5])))).toEqual([
      "W 5,65,5 2",
      "PP 5,65,5 ×6",
      "NC 5,66,5",
      "NC 5,65,4",
      "NC 4,65,5",
      "NC 5,65,5",
      "NC 5,64,5",
      "NC 5,65,6",
      "NC 6,65,5",
    ])
  })

  it("returns to the cold state when the lever turns off", () => {
    const back = branchFor(pub, branchFor(pub, off, "flip").targetNodeId, "flip")
    expect(back.targetNodeId).toBe(off)
    const cells = settled(trackOf(pub, back))
    expect([5, 6, 7, 8].map((x) => powerAt(cells, [x, 65, 5]))).toEqual([0, 0, 0, 0])
  })
})

describe("redstone wire hash order", () => {
  it("spreads negative hashes like Java's HashMap", () => {
    // Hashes self 0, down -31, up 31, north -961, south 961, west -1, east 1; after
    // `h ^ (h >>> 16)` the buckets are 0, 14, 15, 0, 1, 0, 1.
    expect(hashedCenters([0, 0, 0]).map((p) => p.join())).toEqual([
      "0,0,0",
      "0,0,-1",
      "-1,0,0",
      "0,0,1",
      "1,0,0",
      "0,-1,0",
      "0,1,0",
    ])
  })
})

describe("redstone wire step-up", () => {
  const W1: Pos = [5, 65, 5]
  const W2: Pos = [6, 66, 5]
  const build = (capped: boolean) =>
    compileWith(
      [
        ...row([
          [W1, capped ? EAST_WEST : wire("up", "none", "none", "side")],
          [[6, 65, 5], STONE],
        ]),
        [W2, capped ? wire("side", "side", "side", "side") : EAST_WEST],
        ...(capped ? [[[5, 66, 5], STONE] as [Pos, string]] : []),
      ],
      toggle,
    )

  it("climbs a block, and sends one PP to the upper wire around its own shape update", () => {
    const pub = build(false)
    const on = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
    expect(powerAt(settled(on), W2)).toBe(14)
    const labels = runs(steps(on.events.entryFrame, firstResponse(on.events.entryFrame, W1)))
    expect(labels.slice(0, 4)).toEqual(["W 5,65,5 2", "PP 6,66,5", "PP 5,65,5 ×6", "PP 6,66,5"])
  })

  it("does not climb under a conducting block", () => {
    const pub = build(true)
    const on = trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "flip"))
    expect(powerAt(settled(on), W1)).toBe(15)
    expect(settled(on).has(W2.join())).toBe(false)
  })
})

describe("redstone wire cold state", () => {
  it("rejects a stored power that its inputs do not give", () => {
    expectCode(
      () => compileWith(row([[[5, 65, 5], wire("side", "none", "none", "side", 3)]]), toggle),
      "E_INITIAL_STATE_INCOMPLETE",
    )
  })
})

import { expect, it } from "vite-plus/test"

import { sha256 } from "../src/graph/build"
import { canonicalJson, type Pos } from "../src/wire"
import { CheckedRandom } from "../src/world/random"
import { BOUNDS, branchFor, compileWith, expectCode, trackOf } from "./helpers"

const at: Pos = [4, 65, 5]
const tnt: Pos = [5, 65, 5]
const cells: [Pos, string][] = [
  [at, "minecraft:stone_button[face=wall,facing=east,powered=false]"],
  [[3, 65, 5], "minecraft:stone"],
  [tnt, "minecraft:tnt[unstable=false]"],
]
const config = {
  defaultRoot: "cold",
  actions: { press: { type: "button", at } },
  // The TNT falls out of the domain before its fuse expires.
  bounds: { ...BOUNDS, min: [2, 64, 2] },
}

it.each(["enumerate", "seeds"] as const)("replays a random entry action in %s mode", (mode) => {
  const count = mode === "seeds" ? 2 : 3
  const sidecar = {
    ...config,
    ...(mode === "seeds" ? { explore: { seeds: count } } : { explore: {}, randomSamples: count }),
  }
  const pub = compileWith(cells, sidecar)
  const { branches, defaultRootNodeId: root, nodes } = pub.manifest
  const edge = branchFor(pub, root, "press")
  const node = nodes[edge.targetNodeId]
  expect(edge.end).toBe("random")
  expect(edge.targetNodeId).toBe(sha256(canonicalJson(["entry", root, "press"])))
  if (!node || !("random" in node)) throw new Error("missing entry choices")
  expect(node.snapshot).toEqual(nodes[root]?.snapshot)
  expect(trackOf(pub, edge)).toEqual({
    durationGt: 0,
    core: { entryFrame: { delta: [], writes: [], effects: [] }, frames: [] },
    events: { entryFrame: [], frames: [] },
  })
  expect(node.random.map(({ weight }) => weight)).toEqual(
    Array.from({ length: count }, () => 1 / count),
  )
  for (const [sample, { branch }] of node.random.entries()) {
    const outcome = branches[branch]
    if (!outcome) throw new Error("missing entry outcome track")
    const { core, events } = trackOf(pub, outcome)
    const press = { kind: "action.begin", actionId: "press", targetPos: at }
    if (mode === "seeds") {
      expect(events.entryFrame.slice(0, 2)).toMatchObject([
        { kind: "random.seed", seed: sample, seeds: count, seq: 0 },
        { ...press, seq: 1 },
      ])
    } else {
      expect(events.entryFrame[0]).toMatchObject(press)
    }
    expect(events.entryFrame).toContainEqual(
      expect.objectContaining({ kind: "random.sample", site: "tntPrime", sample, samples: count }),
    )
    expect(events.entryFrame).toContainEqual(
      expect.objectContaining({ kind: "entity.spawn", entityKind: "tnt", targetPos: tnt }),
    )
    const hash = sha256(canonicalJson(mode === "seeds" ? [sample, root, 0] : [root, sample, 0]))
    const random = new CheckedRandom(BigInt("0x" + hash.slice(0, 16)))
    const angle = random.nextDouble() * Math.fround(2 * Math.PI)
    expect(core.frames[0]?.entities?.[0]).toMatchObject({
      kind: "tnt",
      pos: [
        5.5 - Math.sin(angle) * 0.02,
        65 + (Math.fround(0.2) - 0.04),
        5.5 - Math.cos(angle) * 0.02,
      ],
    })
  }
  if (mode === "seeds") expect(compileWith(cells, sidecar).objects).toEqual(pub.objects)
})

it("requires exploration for an entry draw", () => {
  const sidecar = { ...config, nodes: { cold: { on: { press: { to: "cold" } } } } }
  expect(
    expectCode(() => compileWith(cells, sidecar), "E_RANDOM_NEEDS_EXPLORE").details.pointer,
  ).toBe("/nodes/cold/on/press")
})

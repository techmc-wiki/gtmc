import { describe, expect, it } from "vite-plus/test"

import { compile, type Publication } from "../src/index"
import type { Pos } from "../src/wire"
import { branchFor, trackOf } from "./helpers"
import { json, litematic } from "./litematic"

const B: Pos = [5, 65, 5]
const BUTTON = "minecraft:stone_button[face=floor,facing=north,powered=false]"
const PRESSED = "minecraft:stone_button[face=floor,facing=north,powered=true]"

/** USE-01: a floor stone button on stone at B, inside the domain [2,63,2]..[13,69,13]. */
const blueprint = litematic([
  {
    position: [5, 64, 5],
    size: [1, 2, 1],
    palette: ["minecraft:air", "minecraft:stone", BUTTON],
    block: (_x, y) => (y === 0 ? 1 : 2),
  },
])
const bounds = { min: [2, 63, 2], max: [13, 69, 13] }

function build(): Publication {
  return compile({
    blueprint,
    sidecar: json({
      bounds,
      defaultRoot: "ready",
      actions: { press: { type: "button", at: B } },
      nodes: { ready: { on: { press: { ticks: 20, to: "ready" } } } },
    }),
  })
}

describe("frame write log", () => {
  it("records the button press at entry and release on tick 20", () => {
    const publication = build()
    const branch = branchFor(publication, publication.manifest.defaultRootNodeId, "press")
    const { core } = trackOf(publication, branch)
    expect(core.entryFrame.writes).toEqual([{ pos: B, state: PRESSED }])
    expect(core.frames.flatMap((frame, i) => frame.writes.map((write) => [i + 1, write]))).toEqual([
      [20, { pos: B, state: BUTTON }],
    ])
  })
})

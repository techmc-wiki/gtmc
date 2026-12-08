import { describe, expect, it } from "vite-plus/test"

import { compile, type Publication } from "../src/index"
import type { Pos, TraceEvent } from "../src/wire"
import { trackOf } from "./helpers"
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

function writePositions(log: readonly TraceEvent[]): Pos[] {
  return log.flatMap((event) =>
    event.kind === "world.write" && event.targetPos ? [event.targetPos] : [],
  )
}

describe("frame write log", () => {
  it("lists each frame's writes in the order of its world.write events", () => {
    const publication = build()
    const branch = Object.values(publication.manifest.branches)[0]!
    const { core, events } = trackOf(publication, branch)
    const frames = [core.entryFrame, ...core.frames]
    const logs = [events.entryFrame, ...events.frames]
    expect(frames).toHaveLength(logs.length)
    frames.forEach((frame, i) => {
      const positions = writePositions(logs[i]!)
      expect(frame.writes.map((write) => write.pos)).toEqual(positions)
      expect(frame.writes).toHaveLength(positions.length)
    })
  })

  it("shows the pressed state in the entry write log", () => {
    const publication = build()
    const branch = Object.values(publication.manifest.branches)[0]!
    const { core, events } = trackOf(publication, branch)
    expect(core.entryFrame.writes).toEqual([{ pos: B, state: PRESSED }])
    expect(events.entryFrame.filter((event) => event.kind === "world.write")).toHaveLength(1)
    const total = [core.entryFrame, ...core.frames].reduce(
      (count, frame) => count + frame.writes.length,
      0,
    )
    expect(total).toBe(2)
  })
})

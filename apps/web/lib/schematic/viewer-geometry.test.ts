import { describe, expect, it } from "vite-plus/test"

import { gridSegments, layerSliceBox, type BlockBox } from "./viewer-geometry"

// A 3×2×2 schematic whose content starts off-origin, as Litematica regions can.
const box: BlockBox = { minX: -5, minY: 7, minZ: 3, maxX: -3, maxY: 8, maxZ: 4 }

function segments(positions: Float32Array) {
  const result: number[][] = []
  for (let i = 0; i < positions.length; i += 6) result.push([...positions.subarray(i, i + 6)])
  return result
}

describe("gridSegments", () => {
  it("draws unit cells on block boundaries at the bottom face of the lowest layer", () => {
    const lines = segments(gridSegments(box, 1))

    for (const [x0, y0, z0, x1, y1, z1] of lines) {
      expect([y0, y1]).toEqual([7, 7])
      for (const value of [x0, z0, x1, z1]) expect(Number.isInteger(value)).toBe(true)
    }

    const xLines = lines.filter(([x0, , , x1]) => x0 === x1).map(([x]) => x)
    const zLines = lines.filter(([, , z0, , , z1]) => z0 === z1).map(([, , z]) => z)
    // Blocks span [x, x+1], so three blocks from -5 need lines -5..-2, plus one margin cell.
    expect(xLines).toEqual([-6, -5, -4, -3, -2, -1])
    expect(zLines).toEqual([2, 3, 4, 5, 6])
  })
})

describe("layerSliceBox", () => {
  it("keeps world coordinates and clamps the layer into the box", () => {
    expect(layerSliceBox(box, { mode: "single", y: 8 })).toEqual({ ...box, minY: 8, maxY: 8 })
    expect(layerSliceBox(box, { mode: "below", y: 99 })).toEqual(box)
    expect(layerSliceBox(box, { mode: "single", y: 0 })).toEqual({ ...box, minY: 7, maxY: 7 })
  })
})

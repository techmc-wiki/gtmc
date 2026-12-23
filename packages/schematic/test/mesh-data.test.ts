import { describe, expect, test } from "vite-plus/test"

import { type AtlasData, buildMipChain } from "../src/mesh-data"

/** Transparent atlas with `paint` writing texels through an (x, y, index) hook. */
function atlas(
  width: number,
  height: number,
  paint: (x: number, y: number, i: number, data: Uint8Array) => void = () => {},
): AtlasData {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) paint(x, y, (y * width + x) * 4, rgba)
  }
  return { width, height, rgba }
}

describe("buildMipChain", () => {
  test("hard-alpha sprites survive every level instead of averaging below the cutoff", () => {
    // A one-texel line, the shape of redstone dust and rails.
    const source = atlas(8, 8, (x, _y, i, data) => {
      if (x !== 3) return
      data[i] = 255
      data[i + 3] = 255
    })
    const levels = buildMipChain(source)

    expect(levels.map((level) => [level.width, level.height])).toEqual([
      [8, 8],
      [4, 4],
      [2, 2],
      [1, 1],
    ])
    for (const { data } of levels.slice(1)) {
      const opaque: number[] = []
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 255) opaque.push(i)
      }
      // A 0.5 cutoff would erase the line at level 1 (alpha 64) and level 2 (alpha 16).
      expect(opaque.length).toBeGreaterThan(0)
      // Alpha-weighted averaging keeps the line's colour, not transparent black.
      for (const i of opaque) expect([data[i], data[i + 1], data[i + 2]]).toEqual([255, 0, 0])
    }
  })

  test("partially transparent texels keep their averaged alpha", () => {
    const source = atlas(2, 2, (_x, _y, i, data) => {
      data[i] = 0
      data[i + 3] = 200
    })
    const [base, level] = buildMipChain(source)

    expect(base.width).toBe(2)
    expect(level?.width).toBe(1)
    expect(level?.data[3]).toBe(200)
    expect(level?.data[0]).toBe(0)
  })
})

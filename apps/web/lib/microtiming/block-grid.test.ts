import type { Pos } from "@gtmc/microtiming/wire"
import { describe, expect, test } from "vite-plus/test"

import { type BlockGrid, blockGrid, castRay } from "./block-grid"

const gridOf = (...positions: Pos[]) =>
  blockGrid(positions.map((pos) => ({ pos, state: `minecraft:stone_${pos.join("_")}` })))

/** Casts from `from` through `to`. */
function cast(grid: BlockGrid, from: Pos, to: Pos) {
  const delta: Pos = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const length = Math.hypot(...delta)
  return castRay(grid, from, [delta[0] / length, delta[1] / length, delta[2] / length])
}

describe("castRay", () => {
  test("the nearest block wins, with its own state", () => {
    const grid = gridOf([9, 0, 0], [3, 0, 0], [20, 0, 0])
    expect(cast(grid, [-5, 0.4, 0.6], [30, 0.5, 0.5])).toEqual({
      at: [3, 0, 0],
      state: "minecraft:stone_3_0_0",
      against: [2, 0, 0],
    })
    expect(cast(grid, [30, 0.4, 0.6], [-5, 0.5, 0.5])?.at).toEqual([20, 0, 0])
  })

  // `at` sits at a chunk corner, so each axis enters one way across a chunk border.
  test.each<[string, Pos, Pos]>([
    ["west", [-9.3, 0.4, 0.6], [-1, 0, 0]],
    ["east", [9.3, 0.4, 0.6], [1, 0, 0]],
    ["below", [0.4, -9.3, 0.6], [0, -1, 0]],
    ["above", [0.4, 9.3, 0.6], [0, 1, 0]],
    ["north", [0.4, 0.6, -9.3], [0, 0, -1]],
    ["south", [0.4, 0.6, 9.3], [0, 0, 1]],
  ])("a slanted ray from the %s reports the cell on that side", (_side, from, against) => {
    expect(cast(gridOf([0, 0, 0]), from, [0.5, 0.5, 0.5])).toMatchObject({ at: [0, 0, 0], against })
  })

  test("a ray parallel to an axis stays in its row", () => {
    const grid = gridOf([15, 0, 5], [16, 0, 5], [16, 1, 5])
    expect(castRay(grid, [16.5, 40, 5.5], [0, -1, 0])).toMatchObject({
      at: [16, 1, 5],
      against: [16, 2, 5],
    })
    // Exactly on the plane between two chunks.
    expect(castRay(grid, [16, 40, 5.5], [0, -1, 0])?.at).toEqual([16, 1, 5])
    expect(castRay(grid, [17, 40, 5.5], [0, -1, 0])).toBeNull()
  })

  test("a ray that passes the blocks or points away misses", () => {
    const grid = gridOf([0, 0, 0], [2, 0, 0])
    expect(cast(grid, [-5, 1.5, 0.5], [5, 1.2, 0.5])).toBeNull()
    expect(cast(grid, [1.5, 5, 0.5], [1.5, -5, 0.5])).toBeNull()
    expect(cast(grid, [-5, 0.5, 0.5], [-9, 0.5, 0.5])).toBeNull()
    expect(cast(blockGrid([]), [0, 0, 0], [1, 1, 1])).toBeNull()
  })

  test("an eye inside the grid sees only what is ahead of it", () => {
    const grid = gridOf([2, 5, 5], [5, 5, 5], [8, 5, 5])
    expect(cast(grid, [6.5, 5.5, 5.5], [20, 5.5, 5.5])?.at).toEqual([8, 5, 5])
    expect(cast(grid, [6.5, 5.5, 5.5], [-20, 5.5, 5.5])).toMatchObject({
      at: [5, 5, 5],
      against: [6, 5, 5],
    })
  })

  test("an eye inside a block sees out of it", () => {
    const grid = gridOf([5, 5, 5], [8, 5, 5])
    expect(cast(grid, [5.5, 5.5, 5.5], [20, 5.5, 5.5])?.at).toEqual([8, 5, 5])
  })

  test("negative coordinates keep their cells", () => {
    const grid = gridOf([-1, -64, -17], [-1, -66, -17])
    expect(cast(grid, [-0.5, -50, -16.5], [-0.5, -70, -16.5])).toMatchObject({
      at: [-1, -64, -17],
      against: [-1, -63, -17],
    })
    expect(cast(grid, [-20, -65.5, -16.5], [5, -65.5, -16.5])).toMatchObject({
      at: [-1, -66, -17],
      against: [-2, -66, -17],
    })
  })

  test("reaches across the gap between two distant regions", () => {
    const far = 1_000_000_000
    const grid = gridOf([0, 0, 0], [far, 0, 0])
    expect(castRay(grid, [1.5, 0.5, 0.5], [1, 0, 0])).toMatchObject({
      at: [far, 0, 0],
      against: [far - 1, 0, 0],
    })
    expect(castRay(grid, [1.5, 0.5, 0.5], [-1, 0, 0])?.at).toEqual([0, 0, 0])
  })
})

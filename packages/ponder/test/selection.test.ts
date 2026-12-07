import { BlockPos, SceneBuildingUtil } from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

const util = new SceneBuildingUtil(new BlockPos(6, 5, 6))

describe("selection building", () => {
  test("a layer spans the whole horizontal bounds", () => {
    expect(util.select().layer(0).size).toBe(36)
  })

  test("substract removes single positions", () => {
    const remaining = util
      .select()
      .fromTo(1, 1, 1, 3, 1, 1)
      .substract(util.select().position(2, 1, 1))

    expect(remaining.size).toBe(2)
  })

  test("center is measured from the block bounds", () => {
    const center = util.select().fromTo(0, 0, 0, 1, 0, 1).getCenter()

    expect([center.x, center.y, center.z]).toEqual([1, 0.5, 1])
  })
})

import { readFileSync } from "node:fs"

import {
  BlockPos,
  type BlockPosLike,
  buildSectionMesh,
  createPonderResources,
  PonderLevel,
  type PonderBlockState,
  type PonderResourcesJson,
  parseBlockState,
  Selection,
  type StructureTemplate,
  toBlockPos,
} from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("./fixtures/mini-resources.json", import.meta.url), "utf-8"),
  ) as PonderResourcesJson,
)

type BlockEntry = readonly [BlockPosLike, PonderBlockState]

const STONE = parseBlockState("stone", resources)
const GLASS = parseBlockState("red_stained_glass", resources)
const WATER = parseBlockState("water", resources)
const WATERLOGGED_STONE = STONE.with("waterlogged", "true")
const WATERLOGGED_LEVER = parseBlockState(
  "lever[face=floor,facing=north,powered=false]",
  resources,
).with("waterlogged", "true")

function level(entries: readonly BlockEntry[]): PonderLevel {
  const template: StructureTemplate = {
    size: new BlockPos(4, 2, 4),
    blocks: entries.map(([position, state]) => ({ pos: toBlockPos(position), state })),
    unknownBlocks: [],
    ignoredEntityCount: 0,
  }
  return new PonderLevel(template)
}

describe("buildSectionMesh", () => {
  test("adjacent opaque blocks cull their shared faces", () => {
    const mesh = buildSectionMesh(
      level([
        [new BlockPos(0, 0, 0), STONE],
        [new BlockPos(1, 0, 0), STONE],
      ]),
      new Selection([new BlockPos(0, 0, 0), new BlockPos(1, 0, 0)]),
      resources,
    )

    expect(mesh.opaque.quadCount).toBe(10)
    expect(mesh.translucent.quadCount).toBe(0)
    expect(mesh.warnings).toEqual([])
  })

  test("separate selections keep every boundary face", () => {
    const world = level([
      [new BlockPos(0, 0, 0), STONE],
      [new BlockPos(1, 0, 0), STONE],
    ])

    const left = buildSectionMesh(world, new Selection([new BlockPos(0, 0, 0)]), resources)
    const right = buildSectionMesh(world, new Selection([new BlockPos(1, 0, 0)]), resources)

    expect(left.opaque.quadCount).toBe(6)
    expect(right.opaque.quadCount).toBe(6)
  })

  test("translucent blocks go to the translucent buffer", () => {
    const mesh = buildSectionMesh(
      level([[new BlockPos(0, 0, 0), GLASS]]),
      new Selection([new BlockPos(0, 0, 0)]),
      resources,
    )

    expect(mesh.opaque.quadCount).toBe(0)
    expect(mesh.translucent.quadCount).toBe(6)
    expect(mesh.warnings).toEqual([])
  })

  test("waterlogged blocks emit a water surface", () => {
    const mesh = buildSectionMesh(
      level([[new BlockPos(0, 0, 0), WATERLOGGED_LEVER]]),
      new Selection([new BlockPos(0, 0, 0)]),
      resources,
    )

    expect(mesh.translucent.quadCount).toBeGreaterThan(0)
    expect(mesh.warnings).toEqual([])
  })

  test("water does not cull a waterlogged block's solid faces", () => {
    const alone = buildSectionMesh(
      level([[new BlockPos(0, 0, 0), WATERLOGGED_STONE]]),
      new Selection([new BlockPos(0, 0, 0)]),
      resources,
    )
    const besideWater = buildSectionMesh(
      level([
        [new BlockPos(0, 0, 0), WATERLOGGED_STONE],
        [new BlockPos(1, 0, 0), WATER],
      ]),
      new Selection([new BlockPos(0, 0, 0), new BlockPos(1, 0, 0)]),
      resources,
    )

    expect(alone.opaque.quadCount).toBe(6)
    expect(besideWater.opaque.quadCount).toBe(6)
    expect(besideWater.warnings).toEqual([])
  })
})

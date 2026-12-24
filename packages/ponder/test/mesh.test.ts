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
  VERTEX_STRIDE_FLOATS,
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

interface DrawnQuad {
  center: number[]
  positions: number[][]
  /** Relative to the place of the block's texture in the atlas. */
  uvs: number[][]
}

function drawnQuads(state: string, texture: string): DrawnQuad[] {
  const pos = new BlockPos(0, 0, 0)
  const { opaque, warnings } = buildSectionMesh(
    level([[pos, parseBlockState(state, resources)]]),
    new Selection([pos]),
    resources,
  )
  expect(warnings).toEqual([])

  const [u0, v0, u1, v1] = resources.getTextureUV(texture)
  return Array.from({ length: opaque.quadCount }, (_, quad) => {
    const vertices = [0, 1, 2, 3].map((corner) => {
      const start = (quad * 4 + corner) * VERTEX_STRIDE_FLOATS
      return opaque.vertices.subarray(start, start + 5)
    })
    return {
      center: [...opaque.centers.subarray(quad * 3, quad * 3 + 3)],
      positions: vertices.map(([x, y, z]) => [x, y, z]),
      uvs: vertices.map(([, , , u, v]) => [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)]),
    }
  })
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

  test.each(["up", "down", "north", "south", "west", "east"])(
    "the undyed shulker box facing %s matches a dyed one, with its own texture",
    (facing) => {
      const undyed = drawnQuads(`shulker_box[facing=${facing}]`, "minecraft:entity/shulker/shulker")
      const dyed = drawnQuads(
        `white_shulker_box[facing=${facing}]`,
        "minecraft:entity/shulker/shulker_white",
      )

      expect(undyed).toHaveLength(12)
      expect(undyed).toEqual(dyed)
    },
  )

  test.each([
    { facing: "north", min: [0.25, 0.25, 0.5], max: [0.75, 0.75, 1] },
    { facing: "south", min: [0.25, 0.25, 0], max: [0.75, 0.75, 0.5] },
    { facing: "west", min: [0.5, 0.25, 0.25], max: [1, 0.75, 0.75] },
    { facing: "east", min: [0, 0.25, 0.25], max: [0.5, 0.75, 0.75] },
  ])(
    "a wall skull facing $facing hangs on the wall behind it and looks away from it",
    ({ facing, min, max }) => {
      const quads = drawnQuads(
        `skeleton_wall_skull[facing=${facing}]`,
        "minecraft:entity/skeleton/skeleton",
      )

      expect(quads).toHaveLength(6)
      const positions = quads.flatMap((quad) => quad.positions)
      for (const axis of [0, 1, 2]) {
        const values = positions.map((position) => position[axis])
        expect(Math.min(...values)).toBeCloseTo(min[axis], 5)
        expect(Math.max(...values)).toBeCloseTo(max[axis], 5)
      }

      // The face is the 8x8 square at (8, 8) of the 64x32 texture. The skull fills
      // the half of the cell at the wall, so only its front is at the cell's center.
      const faces = quads.filter(({ uvs }) =>
        uvs.every(([u, v]) => u >= 8 / 64 && u <= 16 / 64 && v >= 8 / 32 && v <= 16 / 32),
      )
      expect(faces).toHaveLength(1)
      for (const value of faces[0].center) expect(value).toBeCloseTo(0.5, 5)
    },
  )

  test.each([
    { rotation: 0, looks: [0, -1] },
    { rotation: 2, looks: [Math.SQRT1_2, -Math.SQRT1_2] },
    { rotation: 4, looks: [1, 0] },
    { rotation: 8, looks: [0, 1] },
    { rotation: 12, looks: [-1, 0] },
  ])("a floor skull with rotation $rotation looks where vanilla's does", ({ rotation, looks }) => {
    const faces = drawnQuads(
      `skeleton_skull[rotation=${rotation}]`,
      "minecraft:entity/skeleton/skeleton",
    ).filter(({ uvs }) =>
      uvs.every(([u, v]) => u >= 8 / 64 && u <= 16 / 64 && v >= 8 / 32 && v <= 16 / 32),
    )

    expect(faces).toHaveLength(1)
    const [x, , z] = faces[0].center
    expect(x).toBeCloseTo(0.5 + looks[0] / 4, 5)
    expect(z).toBeCloseTo(0.5 + looks[1] / 4, 5)
  })
})

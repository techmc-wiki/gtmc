import fs from "node:fs"
import path from "node:path"

import * as nuc from "nucleation"
import { describe, expect, test } from "vite-plus/test"

import { MESH_BLOCK_OFFSET, SchematicMesher, schematicBox } from "../src/mesh"

function loadPack() {
  return nuc.ResourcePack.fromBytes([
    ...fs.readFileSync(path.join(__dirname, "../../../apps/web/public/pack.zip")),
  ])
}

/** World-space extent of a flat position stream. */
function extent(positions: Float32Array) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[i + axis]
      min[axis] = Math.min(min[axis]!, value)
      max[axis] = Math.max(max[axis]!, value)
    }
  }
  return { min, max }
}

/** Mesh coordinate as the viewer places it, rounded off quantization noise. */
const placed = (value: number) => Math.round((value + MESH_BLOCK_OFFSET) * 1000) / 1000

describe("SchematicMesher", () => {
  test("offset mesh puts block faces on integer coordinates matching the grid box", () => {
    const pack = loadPack()
    const schematic = nuc.Schematic.create("probe")
    schematic.setBlock(-2, 5, 3, "minecraft:stone")
    const box = schematicBox(schematic)!
    const mesh = new SchematicMesher(nuc, schematic, pack, box).mesh(null)!

    const { min, max } = extent(mesh.positions)
    expect(min.map(placed)).toEqual([box.minX, box.minY, box.minZ])
    expect(max.map(placed)).toEqual([box.maxX + 1, box.maxY + 1, box.maxZ + 1])

    // Raw export centers the block; the viewer offset restores [x, x + 1].
    expect(min[0]).toBeCloseTo(-2.5)
    expect(max[0]).toBeCloseTo(-1.5)
    expect(min.map(placed)).toEqual([-2, 5, 3])
  }, 30_000)

  test("single-layer filter meshes only the selected layer", () => {
    const pack = loadPack()
    const schematic = nuc.Schematic.create("probe")
    schematic.setBlock(-2, 5, 3, "minecraft:stone")
    schematic.setBlock(0, 6, 4, "minecraft:stone")
    const box = schematicBox(schematic)!
    expect(box).toEqual({ minX: -2, minY: 5, minZ: 3, maxX: 0, maxY: 6, maxZ: 4 })

    const mesh = new SchematicMesher(nuc, schematic, pack, box).mesh({ mode: "single", y: 5 })!
    const { min, max } = extent(mesh.positions)
    expect(min.map(placed)).toEqual([-2, 5, 3])
    expect(max.map(placed)).toEqual([-1, 6, 4])
  }, 30_000)

  test("stone-only mesh keeps every triangle opaque and caches per filter", () => {
    const pack = loadPack()
    const schematic = nuc.Schematic.create("probe")
    schematic.setBlock(-2, 5, 3, "minecraft:stone")
    const mesher = new SchematicMesher(nuc, schematic, pack, schematicBox(schematic)!)

    expect(mesher.has(null)).toBe(false)
    const mesh = mesher.mesh(null)!
    expect(mesher.has(null)).toBe(true)

    const vertexCount = mesh.positions.length / 3
    expect(Number.isInteger(vertexCount)).toBe(true)
    expect(mesh.normals.length).toBe(vertexCount * 3)
    expect(mesh.uvs.length).toBe(vertexCount * 2)
    expect(mesh.colors.length).toBe(vertexCount * 4)
    expect(mesh.indices.length).toBeGreaterThan(0)
    expect(mesh.indices.length % 3).toBe(0)
    expect(mesh.opaqueIndexCount).toBe(mesh.indices.length)
    expect(mesh.translucentCenters.length).toBe(0)

    expect(mesh.atlas.width).toBeGreaterThan(0)
    expect(mesh.atlas.height).toBeGreaterThan(0)
    expect(mesh.atlas.rgba.length).toBe(mesh.atlas.width * mesh.atlas.height * 4)

    expect(mesher.mesh(null)).toBe(mesh)
  }, 30_000)

  test("translucent atlas triangles move behind the opaque range", () => {
    const pack = loadPack()
    const schematic = nuc.Schematic.create("probe")
    schematic.setBlock(0, 0, 0, "minecraft:stone")
    schematic.setBlock(1, 0, 0, "minecraft:water")
    const mesh = new SchematicMesher(nuc, schematic, pack, schematicBox(schematic)!).mesh(null)!

    expect(mesh.opaqueIndexCount).toBeGreaterThan(0)
    expect(mesh.opaqueIndexCount).toBeLessThan(mesh.indices.length)
    const blendedIndexCount = mesh.indices.length - mesh.opaqueIndexCount
    expect(blendedIndexCount % 3).toBe(0)
    expect(mesh.translucentCenters.length).toBe(blendedIndexCount)
    expect(mesh.atlas.rgba.length).toBe(mesh.atlas.width * mesh.atlas.height * 4)
  }, 30_000)
})

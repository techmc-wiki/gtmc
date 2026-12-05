import fs from "node:fs"
import path from "node:path"

import * as nuc from "nucleation"
import { describe, expect, test } from "vite-plus/test"

import { MESH_BLOCK_OFFSET, SchematicMesher, schematicBox } from "./viewer-mesh"

interface GlbJson {
  nodes: { mesh?: number; translation?: number[]; scale?: number[] }[]
  meshes: { primitives: { attributes: { POSITION: number } }[] }[]
  accessors: { min: number[]; max: number[] }[]
}

/** World-space extent of every mesh node; positions may be quantized under a node transform. */
function glbExtent(glb: Uint8Array) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  const jsonLength = view.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as GlbJson
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue
    const translation = node.translation ?? [0, 0, 0]
    const scale = node.scale ?? [1, 1, 1]
    for (const primitive of json.meshes[node.mesh]!.primitives) {
      const accessor = json.accessors[primitive.attributes.POSITION]!
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis]!, translation[axis]! + scale[axis]! * accessor.min[axis]!)
        max[axis] = Math.max(max[axis]!, translation[axis]! + scale[axis]! * accessor.max[axis]!)
      }
    }
  }
  return { min, max }
}

/** Mesh coordinate as the viewer places it, rounded off quantization noise. */
const placed = (value: number) => Math.round((value + MESH_BLOCK_OFFSET) * 1000) / 1000

describe("SchematicMesher", () => {
  test("offset mesh puts block faces on integer coordinates matching the grid box", () => {
    const pack = nuc.ResourcePack.fromBytes([
      ...fs.readFileSync(path.join(__dirname, "../../public/pack.zip")),
    ])
    const schematic = nuc.Schematic.create("probe")
    schematic.setBlock(-2, 5, 3, "minecraft:stone")
    schematic.setBlock(0, 6, 4, "minecraft:stone")
    const box = schematicBox(schematic)!
    const glb = new SchematicMesher(nuc, schematic, pack, box).mesh(null)!

    const { min, max } = glbExtent(glb)
    expect(min.map(placed)).toEqual([box.minX, box.minY, box.minZ])
    expect(max.map(placed)).toEqual([box.maxX + 1, box.maxY + 1, box.maxZ + 1])
  }, 30_000)
})

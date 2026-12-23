import type * as Nucleation from "nucleation"

import { layerFilterKey, layerSliceBox, type BlockBox, type LayerFilter } from "./geometry"
import type { MeshData } from "./mesh-data"

type NucleationModule = typeof Nucleation
type Schematic = InstanceType<NucleationModule["Schematic"]>
type ResourcePack = InstanceType<NucleationModule["ResourcePack"]>

const MESH_CACHE_LIMIT = 24
const EMPTY_FLOAT32 = new Float32Array(0)
/** Vertex alpha Nucleation gives an unshaded element that has a single face. */
const NUCLEATION_GLOW_ALPHA = Math.fround(0.4)

/**
 * `RawMeshExport` declares its copy targets as `Array<number>`, but the
 * diplomat wrapper only reads `.length` and `.set(...)`, then copies the
 * result back into the passed array. Passing typed arrays avoids a
 * `number[]` round trip per vertex stream.
 */
type StreamTarget = Float32Array | Uint32Array | Uint8Array

interface RawMeshStreams {
  vertexCount(): number
  triangleCount(): number
  textureWidth(): number
  textureHeight(): number
  textureRgbaLen(): number
  copyPositions(out: StreamTarget): number
  copyNormals(out: StreamTarget): number
  copyUvs(out: StreamTarget): number
  copyColors(out: StreamTarget): number
  copyIndices(out: StreamTarget): number
  copyTextureRgba(out: StreamTarget): number
}

/**
 * Nucleation's raw mesh centers block (x, y, z) on (x, y, z), spanning
 * [x - 0.5, x + 0.5]. Shifting the mesh by this amount puts block boundaries
 * on integer coordinates, the convention of `geometry`.
 */
export const MESH_BLOCK_OFFSET = 0.5

/** Tight content box of a schematic, or `null` when it holds no blocks. */
export function schematicBox(schematic: Schematic): BlockBox | null {
  let min: { x: number; y: number; z: number }
  let max: { x: number; y: number; z: number }
  try {
    min = schematic.tightBoundsMin()
    max = schematic.tightBoundsMax()
  } catch {
    // Nucleation reports an empty schematic as `NotFound`.
    return null
  }
  return { minX: min.x, minY: min.y, minZ: min.z, maxX: max.x, maxY: max.y, maxZ: max.z }
}

/**
 * Renderer mesh for a whole schematic. Nucleation throws for one without blocks, and traps when it
 * is too complex to mesh.
 */
export function meshSchematic(
  nuc: NucleationModule,
  schematic: Schematic,
  pack: ResourcePack,
): MeshData {
  const raw = nuc.RawMeshExport.create(
    schematic,
    pack,
    nuc.MeshConfig.create(),
  ) as unknown as RawMeshStreams

  const vertexCount = raw.vertexCount()
  const triangleCount = raw.triangleCount()
  const width = raw.textureWidth()
  const height = raw.textureHeight()

  const positions = new Float32Array(vertexCount * 3)
  const normals = new Float32Array(vertexCount * 3)
  const uvs = new Float32Array(vertexCount * 2)
  const colors = new Float32Array(vertexCount * 4)
  const indices = new Uint32Array(triangleCount * 3)
  const rgba = new Uint8Array(raw.textureRgbaLen())
  raw.copyPositions(positions)
  raw.copyNormals(normals)
  raw.copyUvs(uvs)
  raw.copyColors(colors)
  // Minecraft draws these faces solid. Faded, they fall under the opaque pass's alpha cutoff.
  for (let alpha = 3; alpha < colors.length; alpha += 4) {
    if (colors[alpha] === NUCLEATION_GLOW_ALPHA) colors[alpha] = 1
  }
  raw.copyIndices(indices)
  raw.copyTextureRgba(rgba)

  const split = splitByAtlasAlpha(indices, uvs, positions, rgba, width, height)

  return {
    positions,
    normals,
    uvs,
    colors,
    indices: split.indices,
    opaqueIndexCount: split.opaqueIndexCount,
    translucentCenters: split.translucentCenters,
    atlas: { width, height, rgba },
  }
}

/**
 * Meshes layer slices of one schematic and keeps recent meshes, so scrubbing
 * back over visited layers costs only a cache lookup.
 *
 * Meshing is synchronous WASM; exhausting the mesher (very complex
 * schematics) surfaces as a trap rather than a regular Error, so callers
 * must treat any throw from `mesh` as "too detailed".
 */
export class SchematicMesher {
  private readonly cache = new Map<string, MeshData>()
  /** Duration of the last uncached mesh, used to decide whether live scrubbing is affordable. */
  lastMeshMs = 0

  constructor(
    private readonly nuc: NucleationModule,
    private readonly schematic: Schematic,
    private readonly pack: ResourcePack,
    readonly box: BlockBox,
  ) {}

  has(filter: LayerFilter): boolean {
    return this.cache.has(layerFilterKey(filter))
  }

  /** Renderer mesh for the filtered layers; `null` when the slice holds no blocks. */
  mesh(filter: LayerFilter): MeshData | null {
    const key = layerFilterKey(filter)
    const cached = this.cache.get(key)
    if (cached) {
      this.cache.delete(key)
      this.cache.set(key, cached)
      return cached
    }

    const startedAt = performance.now()
    const target = filter ? this.slice(filter) : this.schematic
    if (!target) return null

    const mesh = meshSchematic(this.nuc, target, this.pack)
    this.lastMeshMs = performance.now() - startedAt

    this.cache.set(key, mesh)
    if (this.cache.size > MESH_CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    return mesh
  }

  private slice(filter: Exclude<LayerFilter, null>): Schematic | null {
    const box = layerSliceBox(this.box, filter)
    const target = this.nuc.Schematic.create("slice")
    // Copy in place so the slice keeps world coordinates and lines up with the grid.
    target.copyRegion(
      this.schematic,
      box.minX,
      box.minY,
      box.minZ,
      box.maxX,
      box.maxY,
      box.maxZ,
      box.minX,
      box.minY,
      box.minZ,
      "[]",
    )
    return schematicBox(target) ? target : null
  }
}

interface IndexSplit {
  indices: Uint32Array
  opaqueIndexCount: number
  translucentCenters: Float32Array
}

/**
 * Order triangles opaque first, blended second, so the renderer can draw two
 * ranges without reading the atlas. A triangle is blended when its most opaque
 * atlas sample is partially transparent; fully transparent and fully opaque
 * triangles stay in the opaque pass.
 */
function splitByAtlasAlpha(
  indices: Uint32Array,
  uvs: Float32Array,
  positions: Float32Array,
  rgba: Uint8Array,
  width: number,
  height: number,
): IndexSplit {
  const triangleCount = indices.length / 3
  if (triangleCount === 0) {
    return { indices, opaqueIndexCount: 0, translucentCenters: EMPTY_FLOAT32 }
  }

  const sampleable = width > 0 && height > 0
  const blended = new Uint8Array(triangleCount)
  let blendedCount = 0
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    let maxAlpha = 0
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[triangle * 3 + corner]
      const alpha = sampleable
        ? sampleAlpha(rgba, width, height, uvs[vertex * 2], uvs[vertex * 2 + 1])
        : 0
      if (alpha > maxAlpha) maxAlpha = alpha
    }
    if (maxAlpha > 0.01 && maxAlpha < 0.99) {
      blended[triangle] = 1
      blendedCount++
    }
  }

  if (blendedCount === 0) {
    return { indices, opaqueIndexCount: indices.length, translucentCenters: EMPTY_FLOAT32 }
  }

  const ordered = new Uint32Array(indices.length)
  const centers = new Float32Array(blendedCount * 3)
  const opaqueIndexCount = (triangleCount - blendedCount) * 3
  let opaqueWrite = 0
  let blendedWrite = opaqueIndexCount
  let centerWrite = 0
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const a = indices[triangle * 3]
    const b = indices[triangle * 3 + 1]
    const c = indices[triangle * 3 + 2]
    if (blended[triangle]) {
      ordered[blendedWrite++] = a
      ordered[blendedWrite++] = b
      ordered[blendedWrite++] = c
      centers[centerWrite++] = (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3
      centers[centerWrite++] =
        (positions[a * 3 + 1] + positions[b * 3 + 1] + positions[c * 3 + 1]) / 3
      centers[centerWrite++] =
        (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) / 3
    } else {
      ordered[opaqueWrite++] = a
      ordered[opaqueWrite++] = b
      ordered[opaqueWrite++] = c
    }
  }
  return { indices: ordered, opaqueIndexCount, translucentCenters: centers }
}

/** Alpha at the atlas texel under a UV coordinate, in `[0, 1]`. */
function sampleAlpha(
  rgba: Uint8Array,
  width: number,
  height: number,
  u: number,
  v: number,
): number {
  const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)))
  const y = Math.min(height - 1, Math.max(0, Math.floor(v * height)))
  return rgba[(y * width + x) * 4 + 3] / 255
}

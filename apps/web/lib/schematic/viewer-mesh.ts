import type * as Nucleation from "nucleation"
import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

import { layerFilterKey, layerSliceBox, type BlockBox, type LayerFilter } from "./viewer-geometry"

type NucleationModule = typeof Nucleation
type Schematic = InstanceType<NucleationModule["Schematic"]>
type ResourcePack = InstanceType<NucleationModule["ResourcePack"]>

const MESH_CACHE_LIMIT = 24

/**
 * Nucleation's GLB centers block (x, y, z) on (x, y, z), spanning [x - 0.5, x + 0.5].
 * Shifting the mesh by this amount puts block boundaries on integer coordinates,
 * the convention of `viewer-geometry`. `MeshResult.bounds()` does not reflect the
 * centering, so never derive placement from it.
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
 * Meshes layer slices of one schematic and keeps recent GLBs, so scrubbing
 * back over visited layers costs only a GLB parse.
 *
 * Meshing is synchronous WASM; exhausting the mesher (very complex
 * schematics) surfaces as a trap rather than a regular Error, so callers
 * must treat any throw from `mesh` as "too detailed".
 */
export class SchematicMesher {
  private readonly cache = new Map<string, Uint8Array>()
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

  /** GLB bytes for the filtered layers; `null` when the slice holds no blocks. */
  mesh(filter: LayerFilter): Uint8Array | null {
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
    const result = this.nuc.MeshResult.create(target, this.pack, this.nuc.MeshConfig.create())
    const glb = base64ToBytes(result.glbDataB64())
    this.lastMeshMs = performance.now() - startedAt

    this.cache.set(key, glb)
    if (this.cache.size > MESH_CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    return glb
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

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export async function parseGlb(bytes: Uint8Array): Promise<THREE.Group> {
  // GLTFLoader.parse wants a standalone ArrayBuffer covering only the GLB.
  const buffer = new Uint8Array(bytes).buffer
  const gltf = await new GLTFLoader().parseAsync(buffer, "")
  return gltf.scene
}

export function disposeObject(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return
    object.geometry.dispose()
    const materials: THREE.Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of materials) {
      if ("map" in material && material.map instanceof THREE.Texture) material.map.dispose()
      material.dispose()
    }
  })
}

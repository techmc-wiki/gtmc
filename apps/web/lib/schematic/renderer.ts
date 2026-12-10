/// <reference types="@vgpu/wgsl/wgsl-types" />
/// <reference types="@webgpu/types" />

import {
  type Draw,
  draw,
  frame as renderFrame,
  type Geometry,
  geometry,
  type Gpu,
  type SharedUniforms,
  sampler,
  type Surface,
  surface,
  type Texture,
  texture,
  uniforms,
} from "vgpu"

import { buildMipChain, type MeshData } from "./mesh-data"
import blockShader from "./shaders/block.wgsl"
import lineShader from "./shaders/line.wgsl"
import { MESH_BLOCK_OFFSET } from "./viewer-mesh"

const IDENTITY: ArrayLike<number> = new Float32Array([
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
])
const OPAQUE_DEPTH = { write: true, compare: "less" } as const
const BLENDED_DEPTH = { write: false, compare: "less" } as const
const OPAQUE_ALPHA_CUTOFF = 0.5
const BLENDED_ALPHA_CUTOFF = 0
/** Above this many blended triangles the build order is kept; sorting costs more than it fixes. */
const MAX_SORTED_TRIANGLES = 20_000
/** Re-sorting is only worth it once the camera turned by roughly this much (1 - cos(angle)). */
const VIEW_DIRECTION_EPSILON = 0.02
/** Grid sits just under the bottom block faces so lines never z-fight with them. */
const GRID_DEPTH_OFFSET = 0.002

export interface SchematicRendererOptions {
  /** Background color in sRGB, 0..1 per channel. */
  clearColor: [number, number, number, number]
}

interface MeshSlot {
  geometry: Geometry
  atlas: Texture
  opaqueDraw: Draw | undefined
  blendedDraw: Draw | undefined
  /** Build-order indices, never mutated; the source for every re-sort. */
  sourceIndices: Uint32Array
  /** Reordered copy written back to the GPU index buffer. */
  workingIndices: Uint32Array | undefined
  opaqueIndexCount: number
  blendedTriangleCount: number
  /** Three floats per blended triangle, block-centered like the positions. */
  centers: Float32Array
  /** Block-space center of the mesh, the pivot blended sorting looks from. */
  anchor: Float32Array | null
  order: Uint32Array
  depths: Float64Array
  direction: Float32Array
  sorted: boolean
}

interface GridSlot {
  geometry: Geometry
  draw: Draw
}

/**
 * WebGPU renderer for one schematic canvas: opaque and blended block draws
 * sharing a single geometry, plus the floor grid on the same depth buffer.
 */
export class SchematicRenderer {
  readonly #gpu: Gpu
  readonly #surface: Surface
  readonly #sampler: GPUSampler
  readonly #frame: SharedUniforms<{ view_proj: ArrayLike<number> }>
  readonly #opaqueParams: SharedUniforms<{ alpha_cutoff: number }>
  readonly #blendedParams: SharedUniforms<{ alpha_cutoff: number }>
  readonly #gridColor: SharedUniforms<{ rgb: number[] }>
  #mesh: MeshSlot | null = null
  #grid: GridSlot | null = null
  #disposed = false

  constructor(gpu: Gpu, canvas: HTMLCanvasElement, options: SchematicRendererOptions) {
    this.#gpu = gpu
    this.#surface = surface(gpu, canvas, {
      clearColor: options.clearColor,
      depth: true,
      msaa: true,
      dpr: [1, 2],
    })
    this.#sampler = sampler(gpu, {
      magFilter: "nearest",
      minFilter: "linear",
      mipmapFilter: "linear",
    })
    this.#frame = uniforms(gpu, { view_proj: IDENTITY })
    this.#opaqueParams = uniforms(gpu, { alpha_cutoff: OPAQUE_ALPHA_CUTOFF })
    this.#blendedParams = uniforms(gpu, { alpha_cutoff: BLENDED_ALPHA_CUTOFF })
    this.#gridColor = uniforms(gpu, { rgb: [1, 1, 1, 1] })
  }

  setMesh(mesh: MeshData | null): void {
    this.#disposeMesh()
    if (this.#disposed || !mesh || mesh.indices.length === 0) return
    if (mesh.positions.length === 0) return

    const atlas = this.#uploadAtlas(mesh.atlas)
    const positionData = mesh.positions as Float32Array<ArrayBuffer>
    const indexData = mesh.indices as Uint32Array<ArrayBuffer>
    const geo = geometry(this.#gpu, {
      buffers: [
        { data: positionData, attributes: { position: "float32x3" }, stride: 12 },
        {
          data: mesh.normals as Float32Array<ArrayBuffer>,
          attributes: { normal: "float32x3" },
          stride: 12,
        },
        {
          data: mesh.uvs as Float32Array<ArrayBuffer>,
          attributes: { uv: "float32x2" },
          stride: 8,
        },
        {
          data: mesh.colors as Float32Array<ArrayBuffer>,
          attributes: { color: "float32x4" },
          stride: 16,
        },
      ],
      indices: indexData,
      label: "schematic-mesh",
    })

    const opaqueIndexCount = Math.min(mesh.opaqueIndexCount, indexData.length)
    const blendedIndexCount = indexData.length - opaqueIndexCount
    const blendedTriangleCount = Math.floor(blendedIndexCount / 3)
    const bindings = {
      frame: this.#frame,
      atlas,
      atlas_sampler: this.#sampler,
    }

    const opaqueDraw =
      opaqueIndexCount > 0
        ? draw(this.#gpu, {
            shader: blockShader,
            geometry: geo.slice({ firstIndex: 0, indexCount: opaqueIndexCount }),
            // Zero-thickness cutouts (redstone dust, rails, plants) ship both
            // faces of one plane. Drawing them unculled leaves two coplanar,
            // oppositely wound triangles whose interpolated depths differ by a
            // ulp, so they z-fight into stripes that crawl as the camera moves.
            cull: "back",
            depth: OPAQUE_DEPTH,
            set: { ...bindings, params: this.#opaqueParams },
            label: "schematic-opaque",
          })
        : undefined
    const blendedDraw =
      blendedTriangleCount > 0
        ? draw(this.#gpu, {
            shader: blockShader,
            geometry: geo.slice({ firstIndex: opaqueIndexCount, indexCount: blendedIndexCount }),
            cull: "back",
            blend: "alpha",
            depth: BLENDED_DEPTH,
            set: { ...bindings, params: this.#blendedParams },
            label: "schematic-blended",
          })
        : undefined

    this.#mesh = {
      geometry: geo,
      atlas,
      opaqueDraw,
      blendedDraw,
      sourceIndices: indexData,
      workingIndices: blendedTriangleCount > 0 ? new Uint32Array(indexData) : undefined,
      opaqueIndexCount,
      blendedTriangleCount,
      centers: mesh.translucentCenters,
      anchor: blendedTriangleCount > 0 ? anchoredCenter(positionData) : null,
      order: new Uint32Array(blendedTriangleCount),
      depths: new Float64Array(blendedTriangleCount),
      direction: new Float32Array(3),
      sorted: false,
    }
  }

  setGrid(segments: Float32Array | null, color: [number, number, number]): void {
    this.#disposeGrid()
    if (this.#disposed || !segments || segments.length < 6) return
    this.#gridColor.set({
      rgb: [srgbToLinear(color[0]), srgbToLinear(color[1]), srgbToLinear(color[2]), 1],
    })
    const positions = new Float32Array(segments.length)
    positions.set(segments)
    for (let i = 1; i < positions.length; i += 3) positions[i] -= GRID_DEPTH_OFFSET
    const geo = geometry(this.#gpu, {
      buffers: [
        {
          data: positions,
          attributes: { position: "float32x3" },
          stride: 12,
        },
      ],
      topology: "line-list",
      label: "schematic-grid",
    })
    this.#grid = {
      geometry: geo,
      draw: draw(this.#gpu, {
        shader: lineShader,
        geometry: geo,
        depth: BLENDED_DEPTH,
        set: { frame: this.#frame, color: this.#gridColor },
        label: "schematic-grid",
      }),
    }
  }

  setClearColor(color: [number, number, number, number]): void {
    if (this.#disposed) return
    this.#surface.clearColor = color
  }

  render(viewProjection: Float32Array, cameraPosition: Float32Array): void {
    if (this.#disposed) return
    this.#frame.set({ view_proj: viewProjection })
    this.#sortBlended(cameraPosition)

    renderFrame(this.#gpu, (frame) => {
      frame.pass(this.#surface, (pass) => {
        const mesh = this.#mesh
        if (mesh?.opaqueDraw) pass.draw(mesh.opaqueDraw)
        if (mesh?.blendedDraw) pass.draw(mesh.blendedDraw)
        if (this.#grid) pass.draw(this.#grid.draw)
      })
    })
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#disposeMesh()
    this.#disposeGrid()
    this.#surface.dispose()
  }

  #uploadAtlas(atlas: MeshData["atlas"]): Texture {
    const levels = buildMipChain(atlas)
    const target = texture(this.#gpu, {
      kind: "2d",
      size: [atlas.width, atlas.height],
      format: "rgba8unorm-srgb",
      mipLevelCount: levels.length,
      usage: ["texture_binding", "copy_dst"],
      label: "schematic-atlas",
    })
    const queue = this.#gpu.gpu.queue
    for (let level = 0; level < levels.length; level++) {
      const { width, height, data } = levels[level]
      queue.writeTexture(
        { texture: target.gpu, mipLevel: level, origin: [0, 0, 0] },
        data,
        { bytesPerRow: width * 4, rowsPerImage: height },
        [width, height, 1],
      )
    }
    return target
  }

  /**
   * Painter's order for the blended range. `centers` and the camera share
   * block space, so `dot(center, viewDirection)` grows towards the camera;
   * ascending order therefore paints the farthest triangles first.
   */
  #sortBlended(cameraPosition: Float32Array): void {
    const slot = this.#mesh
    if (
      !slot ||
      slot.blendedTriangleCount === 0 ||
      slot.blendedTriangleCount > MAX_SORTED_TRIANGLES ||
      !slot.anchor ||
      !slot.workingIndices
    ) {
      return
    }

    const { anchor, direction } = slot
    let dx = cameraPosition[0] - anchor[0]
    let dy = cameraPosition[1] - anchor[1]
    let dz = cameraPosition[2] - anchor[2]
    const length = Math.hypot(dx, dy, dz)
    if (length < 1e-6) return
    dx /= length
    dy /= length
    dz /= length
    if (
      slot.sorted &&
      1 - (dx * direction[0] + dy * direction[1] + dz * direction[2]) <= VIEW_DIRECTION_EPSILON
    ) {
      return
    }
    direction[0] = dx
    direction[1] = dy
    direction[2] = dz
    slot.sorted = true

    const { centers, order, depths, sourceIndices, workingIndices } = slot
    const count = slot.blendedTriangleCount
    for (let triangle = 0; triangle < count; triangle++) {
      order[triangle] = triangle
      const center = triangle * 3
      depths[triangle] = dx * centers[center] + dy * centers[center + 1] + dz * centers[center + 2]
    }
    order.subarray(0, count).sort((a, b) => depths[a] - depths[b])

    const base = slot.opaqueIndexCount
    for (let triangle = 0; triangle < count; triangle++) {
      const from = base + order[triangle] * 3
      const to = base + triangle * 3
      workingIndices[to] = sourceIndices[from]
      workingIndices[to + 1] = sourceIndices[from + 1]
      workingIndices[to + 2] = sourceIndices[from + 2]
    }
    slot.geometry.writeIndices(workingIndices)
  }

  #disposeMesh(): void {
    const slot = this.#mesh
    if (!slot) return
    this.#mesh = null
    slot.opaqueDraw?.dispose()
    slot.blendedDraw?.dispose()
    slot.atlas.destroy()
    slot.geometry.destroy()
  }

  #disposeGrid(): void {
    const grid = this.#grid
    if (!grid) return
    this.#grid = null
    grid.draw.dispose()
    grid.geometry.destroy()
  }
}

/** Block-space center of a centered mesh, used as the sorting pivot. */
function anchoredCenter(positions: Float32Array<ArrayBuffer>): Float32Array {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1]
    const z = positions[i + 2]
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (z < minZ) minZ = z
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  return new Float32Array([
    (minX + maxX) * 0.5 + MESH_BLOCK_OFFSET,
    (minY + maxY) * 0.5 + MESH_BLOCK_OFFSET,
    (minZ + maxZ) * 0.5 + MESH_BLOCK_OFFSET,
  ])
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

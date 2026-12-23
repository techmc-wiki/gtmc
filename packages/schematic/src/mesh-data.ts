/**
 * Renderer-facing mesh format for the schematic viewer.
 *
 * Nucleation's `RawMeshExport` returns separate vertex streams plus one baked
 * atlas. Indices are split so the renderer can draw opaque blocks first and
 * blended blocks second without inspecting the atlas again.
 */
export interface AtlasData {
  width: number
  height: number
  /** Tightly packed RGBA, row-major, `width * height * 4` bytes. */
  rgba: Uint8Array
}

export interface MeshData {
  /** Flat `[x, y, z, ...]` world positions. */
  positions: Float32Array
  /** Flat `[nx, ny, nz, ...]` normals. */
  normals: Float32Array
  /** Flat `[u, v, ...]` atlas coordinates. */
  uvs: Float32Array
  /** Flat `[r, g, b, ...]` vertex colors. */
  colors: Float32Array
  /** Triangle indices. Opaque triangles come first. */
  indices: Uint32Array
  /** Number of indices that belong to the opaque pass. */
  opaqueIndexCount: number
  /** Three floats per blended triangle: the average of its three positions. */
  translucentCenters: Float32Array
  atlas: AtlasData
}

export interface AtlasLevel {
  width: number
  height: number
  data: Uint8Array
}

/**
 * Box-filtered mip chain for an atlas. WebGPU allocates mip storage but never
 * fills it, so the renderer uploads these levels itself.
 *
 * Alpha is coverage-preserving: a texel whose box holds any fully opaque texel
 * stays opaque. Hard-alpha sprites (redstone dust, rails, plants) are mostly
 * holes at 1:1, so averaging their alpha drops every mip under the opaque
 * pass's cutoff and makes them wink in and out as the sampled mip changes with
 * view angle. RGB is averaged weighted by alpha, the premultiplied result, so
 * the surviving texels keep the sprite's colour instead of darkening towards
 * the transparent black around it.
 */
export function buildMipChain(atlas: AtlasData): AtlasLevel[] {
  const levels: AtlasLevel[] = [{ width: atlas.width, height: atlas.height, data: atlas.rgba }]
  let source = atlas.rgba
  let width = atlas.width
  let height = atlas.height

  while (width > 1 || height > 1) {
    const nextWidth = Math.max(1, width >> 1)
    const nextHeight = Math.max(1, height >> 1)
    const next = new Uint8Array(nextWidth * nextHeight * 4)

    for (let y = 0; y < nextHeight; y++) {
      const y0 = Math.min(height - 1, y * 2)
      const y1 = Math.min(height - 1, y * 2 + 1)
      for (let x = 0; x < nextWidth; x++) {
        const x0 = Math.min(width - 1, x * 2)
        const x1 = Math.min(width - 1, x * 2 + 1)
        const i00 = (y0 * width + x0) * 4
        const i10 = (y0 * width + x1) * 4
        const i01 = (y1 * width + x0) * 4
        const i11 = (y1 * width + x1) * 4
        const out = (y * nextWidth + x) * 4

        const a00 = source[i00 + 3] ?? 0
        const a10 = source[i10 + 3] ?? 0
        const a01 = source[i01 + 3] ?? 0
        const a11 = source[i11 + 3] ?? 0
        const coverage = a00 + a10 + a01 + a11
        const opaque = a00 === 255 || a10 === 255 || a01 === 255 || a11 === 255

        next[out + 3] = opaque ? 255 : coverage >> 2
        if (coverage === 0) {
          next[out] = 0
          next[out + 1] = 0
          next[out + 2] = 0
        } else {
          for (let channel = 0; channel < 3; channel++) {
            next[out + channel] =
              ((source[i00 + channel] ?? 0) * a00 +
                (source[i10 + channel] ?? 0) * a10 +
                (source[i01 + channel] ?? 0) * a01 +
                (source[i11 + channel] ?? 0) * a11) /
              coverage
          }
        }
      }
    }

    levels.push({ width: nextWidth, height: nextHeight, data: next })
    source = next
    width = nextWidth
    height = nextHeight
  }

  return levels
}

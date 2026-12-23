import type { UV } from "deepslate/render"

import type { PonderResourcesJson } from "./resources"

/** One PNG to draw into the atlas, in pixels. */
export interface OverlaySprite {
  png: Uint8Array
  x: number
  y: number
  width: number
  height: number
}

const BLOCK_ASSET =
  /^assets\/minecraft\/(?:(blockstates)\/(.+)\.json|(models)\/(block\/.+)\.json|(textures)\/(block\/.+)\.png)$/
/** The bake puts its missing-texture tile at the atlas origin without listing it in `textures`. */
const MISSING_SIZE = 16

/** Returns undefined for malformed JSON. TextDecoder drops a leading byte order mark. */
function readJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return undefined
  }
}

/** Measures a PNG from its header; an animated texture counts as its first frame only. */
function measureSprite(png: Uint8Array, metadata: Uint8Array | undefined) {
  const header = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const width = header.getUint32(16)
  const height = header.getUint32(20)
  const json = metadata && (readJson(metadata) as { animation?: { height?: number } } | undefined)
  const animation = json?.animation
  return { width, height: animation ? Math.min(height, animation.height ?? width) : height }
}

/**
 * Lays a resource pack's block assets over baked resources. `pack` maps ZIP entry paths to their
 * bytes. The atlas keeps its size and every base texture keeps its pixels' place, so the caller
 * draws the base atlas image and then each sprite's top-left `width`x`height` pixels over it.
 */
export function overlayPonderResources(
  base: PonderResourcesJson,
  pack: Record<string, Uint8Array>,
): { resources: PonderResourcesJson; sprites: OverlaySprite[] } {
  const { atlas } = base
  const blockstates = { ...base.blockstates }
  const models = { ...base.models }
  const textures = { ...base.textures }
  const sprites: OverlaySprite[] = []
  const unplaced: { id: string; sprite: OverlaySprite }[] = []

  for (const path in pack) {
    const match = BLOCK_ASSET.exec(path)
    if (!match) continue
    const id = `minecraft:${match[2] ?? match[4] ?? match[6]}`
    if (!match[5]) {
      const json = readJson(pack[path])
      if (json !== undefined) (match[1] ? blockstates : models)[id] = json
      continue
    }

    const png = pack[path]
    const { width, height } = measureSprite(png, pack[`${path}.mcmeta`])
    const sprite: OverlaySprite = { png, x: 0, y: 0, width, height }
    sprites.push(sprite)
    const uv: UV | undefined = base.textures[id]
    if (
      uv &&
      Math.round((uv[2] - uv[0]) * atlas.width) === width &&
      Math.round((uv[3] - uv[1]) * atlas.height) === height
    ) {
      sprite.x = Math.round(uv[0] * atlas.width)
      sprite.y = Math.round(uv[1] * atlas.height)
    } else {
      unplaced.push({ id, sprite })
    }
  }

  // The bake fills shelves from the top, so everything below the lowest base texture is free.
  let y = MISSING_SIZE
  for (const id in base.textures) {
    y = Math.max(y, Math.round(base.textures[id][3] * atlas.height))
  }
  let x = 0
  let shelfHeight = 0
  unplaced.sort((a, b) => b.sprite.height - a.sprite.height || (a.id < b.id ? -1 : 1))
  for (const { id, sprite } of unplaced) {
    const { width, height } = sprite
    if (x + width > atlas.width) {
      y += shelfHeight
      x = 0
      shelfHeight = 0
    }
    // Sprites are sorted by height, so the first one on a shelf sets its height.
    shelfHeight ||= height
    if (width > atlas.width || y + height > atlas.height) {
      throw new Error(`Overlay texture ${id} does not fit the ${atlas.width}x${atlas.height} atlas`)
    }
    sprite.x = x
    sprite.y = y
    textures[id] = [
      x / atlas.width,
      y / atlas.height,
      (x + width) / atlas.width,
      (y + height) / atlas.height,
    ]
    x += width
  }

  return { resources: { ...base, blockstates, models, textures }, sprites }
}

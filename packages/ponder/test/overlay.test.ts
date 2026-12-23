import { readFile } from "node:fs/promises"

import { overlayPonderResources, type PonderResourcesJson } from "@gtmc/ponder"
import { bakePonderResources } from "@gtmc/ponder/bake"
import { unzipSync } from "fflate"
import { describe, expect, test } from "vite-plus/test"

const PUBLIC = new URL("../../../apps/web/public/", import.meta.url)

/** The part of a PNG that the overlay reads: signature, IHDR chunk header, width, height. */
function pngHeader(width: number, height: number): Uint8Array {
  const png = Buffer.alloc(24)
  png.writeUInt32BE(width, 16)
  png.writeUInt32BE(height, 20)
  return png
}

function pixelRects({ atlas, textures }: PonderResourcesJson) {
  return Object.entries(textures).map(([id, uv]) => ({
    id,
    x0: Math.round(uv[0] * atlas.width),
    y0: Math.round(uv[1] * atlas.height),
    x1: Math.round(uv[2] * atlas.width),
    y1: Math.round(uv[3] * atlas.height),
  }))
}

describe("overlayPonderResources", () => {
  test("fits the redstone display pack into the baked vanilla atlas", async () => {
    const [packZip, overlayZip, blockData] = await Promise.all([
      readFile(new URL("pack.zip", PUBLIC)),
      readFile(new URL("xk-redstone-display.zip", PUBLIC)),
      readFile(new URL("../data/blocks-1.21.5.json", import.meta.url), "utf8"),
    ])
    const { resources: base } = await bakePonderResources({
      packZip,
      blockData: JSON.parse(blockData),
    })
    const pack = unzipSync(overlayZip)
    const { resources, sprites } = overlayPonderResources(base, pack)
    const { width, height } = resources.atlas
    expect(resources.atlas).toEqual(base.atlas)

    // Base rects are included even where the id moved, since the base pixels are still drawn.
    const rects = new Map(
      [...pixelRects(base), ...pixelRects(resources)].map((rect) => [
        `${rect.id} ${rect.x0},${rect.y0},${rect.x1},${rect.y1}`,
        rect,
      ]),
    )
    const owners: (string | undefined)[] = Array.from({ length: width * height })
    const overlaps: string[] = []
    for (const { id, x0, y0, x1, y1 } of rects.values()) {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const owner = owners[y * width + x]
          if (owner !== undefined && owner !== id) overlaps.push(`${owner} / ${id}`)
          owners[y * width + x] = id
        }
      }
    }
    expect([...new Set(overlaps)]).toEqual([])
    expect(
      sprites.filter((s) => s.x < 0 || s.y < 0 || s.x + s.width > width || s.y + s.height > height),
    ).toEqual([])

    const unresolved = new Set<string>()
    for (const path in pack) {
      const model = /^assets\/minecraft\/models\/(block\/.+)\.json$/.exec(path)
      if (!model) continue
      const { textures = {} } = resources.models[`minecraft:${model[1]}`] as {
        textures?: Record<string, string>
      }
      for (const texture of Object.values(textures)) {
        if (texture.startsWith("#")) continue
        const id = texture.includes(":") ? texture : `minecraft:${texture}`
        if (!resources.textures[id]) unresolved.add(id)
      }
    }
    // The pack ships no such file: it is a placeholder in a parent model that its children replace.
    expect([...unresolved]).toEqual(["minecraft:block/high_light"])
  }, 60_000)

  test("overrides in place, moves resized textures and leaves the base alone", () => {
    const base: PonderResourcesJson = {
      version: 1,
      atlas: { width: 64, height: 64 },
      textures: {
        "minecraft:block/same": [0.25, 0, 0.5, 0.25],
        "minecraft:block/resized": [0.5, 0, 0.75, 0.25],
      },
      blockstates: {},
      models: { "minecraft:block/broken": { parent: "block/cube" } },
      items: {},
      blocks: {
        "minecraft:same": {
          properties: {},
          defaults: {},
          particleTexture: "minecraft:block/same",
          flags: { opaque: true, semiTransparent: false, selfCulling: false },
        },
      },
      particles: {},
    }
    const before = structuredClone(base)
    const same = pngHeader(16, 32)
    const resized = pngHeader(32, 32)
    const { resources, sprites } = overlayPonderResources(base, {
      "assets/minecraft/textures/block/same.png": same,
      "assets/minecraft/textures/block/same.png.mcmeta": Buffer.from('{"animation":{}}'),
      "assets/minecraft/textures/block/resized.png": resized,
      "assets/minecraft/models/block/broken.json": Buffer.from('{"parent": '),
      "assets/minecraft/models/block/same.json": Buffer.from('\uFEFF{"elements":[]}'),
      "assets/minecraft/models/item/same.json": Buffer.from("{}"),
      "assets/create/models/block/other.json": Buffer.from("{}"),
      "format_48/assets/minecraft/models/block/other.json": Buffer.from("{}"),
    })

    expect(sprites).toEqual([
      { png: same, x: 16, y: 0, width: 16, height: 16 },
      { png: resized, x: 0, y: 16, width: 32, height: 32 },
    ])
    expect(resources.textures).toEqual({
      "minecraft:block/same": [0.25, 0, 0.5, 0.25],
      "minecraft:block/resized": [0, 0.25, 0.5, 0.75],
    })
    expect(resources.models).toEqual({
      "minecraft:block/broken": { parent: "block/cube" },
      "minecraft:block/same": { elements: [] },
    })
    expect(resources.blocks).toEqual(before.blocks)
    expect(base).toEqual(before)
  })
})

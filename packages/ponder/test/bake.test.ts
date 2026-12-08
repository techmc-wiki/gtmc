import { createPonderResources } from "@gtmc/ponder"
import { bakePonderResources } from "@gtmc/ponder/bake"
import { zipSync } from "fflate"
import sharp from "sharp"
import { describe, expect, test } from "vite-plus/test"

describe("bakePonderResources", () => {
  test("bakes the texture atlas and block metadata from a resource pack", async () => {
    const faces = {
      down: { texture: "#down" },
      up: { texture: "#up" },
      north: { texture: "#north" },
      south: { texture: "#south" },
      west: { texture: "#west" },
      east: { texture: "#east" },
    }

    const jsonFiles: Record<string, unknown> = {
      "blockstates/stone.json": { variants: { "": { model: "minecraft:block/stone" } } },
      "models/block/block.json": {},
      "models/block/cube.json": {
        elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces }],
      },
      "models/block/cube_all.json": {
        parent: "minecraft:block/cube",
        textures: { particle: "#all" },
      },
      "models/block/stone.json": {
        parent: "minecraft:block/cube_all",
        textures: { all: "minecraft:block/stone" },
      },
      "items/stone.json": {
        model: { type: "minecraft:model", model: "minecraft:block/stone" },
      },
    }

    const pack: Record<string, Uint8Array> = {}
    for (const [filePath, value] of Object.entries(jsonFiles)) {
      pack[`assets/minecraft/${filePath}`] = Buffer.from(JSON.stringify(value))
    }

    // Two 16x16 textures plus one 16x32 strip cropped to its first frame.
    pack["assets/minecraft/textures/block/stone.png"] = await sharp({
      create: { width: 16, height: 16, channels: 4, background: "#888888" },
    })
      .png()
      .toBuffer()
    pack["assets/minecraft/textures/block/dirt.png"] = await sharp({
      create: { width: 16, height: 16, channels: 4, background: "#79553a" },
    })
      .png()
      .toBuffer()
    pack["assets/minecraft/textures/block/animated.png"] = await sharp({
      create: { width: 16, height: 32, channels: 4, background: "#00ff00" },
    })
      .png()
      .toBuffer()
    pack["assets/minecraft/textures/block/animated.png.mcmeta"] = Buffer.from(
      JSON.stringify({ animation: { height: 16 } }),
    )

    const { resources } = await bakePonderResources({
      packZip: zipSync(pack),
      blockData: { stone: [{}, {}] },
    })

    expect(resources.atlas.width).toBe(1024)

    const animated = resources.textures["minecraft:block/animated"]
    expect(animated).toBeDefined()
    // Only the first animation frame is packed, so the UVs span 16 pixels.
    expect((animated[3] - animated[1]) * resources.atlas.height).toBeCloseTo(16, 6)

    const stone = resources.blocks["minecraft:stone"]
    expect(stone.flags.opaque).toBe(true)
    expect(stone.particleTexture).toBe("minecraft:block/stone")

    const missing = createPonderResources(resources).getTextureUV("minecraft:missingno")
    expect(missing).toEqual([0, 0, 16 / resources.atlas.width, 16 / resources.atlas.height])
  })
})

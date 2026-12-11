import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"

import { createPonderResources, type PonderResourcesJson } from "@gtmc/ponder"
import { expect, test } from "vite-plus/test"

import { workspacePath } from "@/lib/workspace-paths"

import { generateMicrotimingAssets } from "./static-generation"

function int(value: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeInt32BE(value)
  return bytes
}

function text(value: string): Buffer {
  const bytes = Buffer.from(value)
  const size = Buffer.alloc(2)
  size.writeUInt16BE(bytes.length)
  return Buffer.concat([size, bytes])
}

function tag(type: number, name: string, ...body: readonly Buffer[]): Buffer {
  return Buffer.concat([Buffer.from([type]), text(name), ...body])
}

const end = Buffer.from([0])

function compound(name: string, ...body: readonly Buffer[]): Buffer {
  return tag(10, name, ...body, end)
}

function vector(name: string, x: number, y: number, z: number): Buffer {
  return compound(name, tag(3, "x", int(x)), tag(3, "y", int(y)), tag(3, "z", int(z)))
}

function leverBlueprint(): Buffer {
  return gzipSync(
    compound(
      "",
      tag(3, "Version", int(6)),
      tag(3, "MinecraftDataVersion", int(3465)),
      compound(
        "Regions",
        compound(
          "lever",
          vector("Position", 0, 0, 0),
          vector("Size", 1, 2, 1),
          tag(
            9,
            "BlockStatePalette",
            Buffer.from([10]),
            int(2),
            tag(8, "Name", text("minecraft:stone")),
            end,
            tag(8, "Name", text("minecraft:lever")),
            compound(
              "Properties",
              tag(8, "face", text("floor")),
              tag(8, "facing", text("north")),
              tag(8, "powered", text("false")),
            ),
            end,
          ),
          // Two bits per cell: stone (0) below lever (1).
          tag(12, "BlockStates", int(1), int(0), int(4)),
        ),
      ),
    ),
  )
}

const interaction = {
  bounds: { min: [-1, 0, -1], max: [1, 2, 1] },
  defaultRoot: "ready",
  actions: { flip: { type: "lever", at: [0, 1, 0] } },
  nodes: { ready: { on: { flip: { to: "powered" } } }, powered: { stop: true } },
}

test("publishes valid referenced simulations, records a broken one, and omits static schematics", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "gtmc-microtiming-"))
  try {
    const articlesPath = path.join(root, "articles")
    const artifactDir = path.join(root, "data", "articles")
    const outputDir = path.join(root, "public", "microtiming-assets")
    mkdirSync(path.join(articlesPath, "A"), { recursive: true })
    mkdirSync(artifactDir, { recursive: true })
    const blueprint = leverBlueprint()
    for (const name of ["broken", "valid", "live", "static"]) {
      writeFileSync(path.join(articlesPath, "A", `${name}.litematic`), blueprint)
    }
    writeFileSync(path.join(articlesPath, "A", "broken.interaction.json"), "{")
    writeFileSync(
      path.join(articlesPath, "A", "valid.interaction.json"),
      JSON.stringify(interaction),
    )
    writeFileSync(
      path.join(articlesPath, "A", "live.interaction.json"),
      JSON.stringify({
        mode: "live",
        bounds: interaction.bounds,
        actions: interaction.actions,
      }),
    )
    writeFileSync(
      path.join(artifactDir, "chapter.json"),
      JSON.stringify({
        content: [
          '::litematica{url="A/broken.litematic"}',
          '::litematica{url="articles/A/valid.litematic"}',
          '::litematica{url="A/valid.litematic"}',
          '::litematica{url="A/live.litematic"}',
          '::litematica{url="A/static.litematic"}',
        ].join("\n\n"),
      }),
    )
    const resourcesJson: PonderResourcesJson = JSON.parse(
      readFileSync(
        workspacePath("packages", "ponder", "test", "fixtures", "mini-resources.json"),
        "utf-8",
      ),
    )
    const resources = createPonderResources(resourcesJson)
    const { referenceCount, index } = generateMicrotimingAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources,
    })

    expect(referenceCount).toBe(4)
    expect(index["A/broken.litematic"]).toEqual({
      error: expect.stringContaining("E_INTERACTION_JSON"),
    })
    expect(index).not.toHaveProperty(["A/static.litematic"])
    const valid = index["A/valid.litematic"]
    if (!valid || !("manifest" in valid)) {
      throw new Error(`No published manifest: ${JSON.stringify(valid)}`)
    }
    expect(existsSync(path.join(outputDir, valid.manifest, "manifest.json"))).toBe(true)
    const live = index["A/live.litematic"]
    if (!live || !("manifest" in live)) {
      throw new Error(`No published live manifest: ${JSON.stringify(live)}`)
    }
    expect(
      JSON.parse(readFileSync(path.join(outputDir, live.manifest, "manifest.json"), "utf-8")),
    ).toMatchObject({ mode: "live" })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

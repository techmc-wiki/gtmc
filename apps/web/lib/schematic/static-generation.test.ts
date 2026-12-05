import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { afterEach, describe, expect, test } from "vite-plus/test"

import { generateSchematicAssets } from "./static-generation"

const temporaryDirectories: string[] = []

function createWorkspace() {
  const root = mkdtempSync(path.join(os.tmpdir(), "gtmc-schematic-"))
  temporaryDirectories.push(root)

  const articlesPath = path.join(root, "articles")
  const artifactDir = path.join(root, "data", "articles")
  const outputDir = path.join(root, "public", "schematics")
  mkdirSync(articlesPath, { recursive: true })
  mkdirSync(artifactDir, { recursive: true })

  return { articlesPath, artifactDir, outputDir }
}

function writeSchematic(articlesPath: string, repoPath: string, contents = "schematic") {
  const filePath = path.join(articlesPath, repoPath)
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, contents)
  return filePath
}

function writeArtifact(artifactDir: string, name: string, content: string) {
  writeFileSync(path.join(artifactDir, name), JSON.stringify({ content }))
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("generateSchematicAssets", () => {
  test("copies referenced schematics into the static output", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeSchematic(articlesPath, "data/farms/iron.litematic", "schematic-bytes")
    writeArtifact(artifactDir, "iron-farm.json", '::litematica{url="data/farms/iron.litematic"}')

    const result = generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(result).toEqual({ referenceCount: 1, copiedCount: 1, issues: [] })
    expect(readFileSync(path.join(outputDir, "data/farms/iron.litematic"), "utf-8")).toBe(
      "schematic-bytes",
    )
  })

  test("ignores schematic directives in code samples", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeSchematic(articlesPath, "data/farm.litematic")
    writeArtifact(
      artifactDir,
      "guide.json",
      ["```markdown", '::litematica{url="data/farm.litematic"}', "```"].join("\n"),
    )

    const result = generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(result).toEqual({ referenceCount: 0, copiedCount: 0, issues: [] })
    expect(existsSync(path.join(outputDir, "data/farm.litematic"))).toBe(false)
  })

  test("reports missing files while copying the rest", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeSchematic(articlesPath, "data/present.litematic")
    writeArtifact(
      artifactDir,
      "article.json",
      [
        '::litematica{url="data/present.litematic"}',
        '::litematica{url="data/missing.litematic"}',
      ].join("\n"),
    )

    const result = generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(result.copiedCount).toBe(1)
    expect(result.issues).toEqual([
      {
        kind: "missing-file",
        reference: "data/missing.litematic",
        artifact: "article.json",
      },
    ])
    expect(existsSync(path.join(outputDir, "data/present.litematic"))).toBe(true)
  })

  test("reports traversal and external references", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArtifact(
      artifactDir,
      "article.json",
      [
        '::litematica{url="../../etc/passwd"}',
        '::litematica{url="https://example.com/farm.litematic"}',
      ].join("\n"),
    )

    const result = generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(result.copiedCount).toBe(0)
    expect(result.issues.map((issue) => issue.kind)).toEqual([
      "invalid-reference",
      "invalid-reference",
    ])
  })

  test("reports unsupported formats", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeSchematic(articlesPath, "data/notes.txt")
    writeArtifact(artifactDir, "article.json", '::litematica{url="data/notes.txt"}')

    const result = generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(result.copiedCount).toBe(0)
    expect(result.issues).toEqual([
      { kind: "unsupported-format", reference: "data/notes.txt", artifact: "article.json" },
    ])
  })

  test("drops outputs that no longer have references", () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    const stalePath = path.join(outputDir, "stale.litematic")
    mkdirSync(outputDir, { recursive: true })
    writeFileSync(stalePath, "stale")
    writeArtifact(artifactDir, "article.json", "No schematics here.")

    generateSchematicAssets({ articlesPath, artifactDir, outputDir })

    expect(existsSync(stalePath)).toBe(false)
  })
})

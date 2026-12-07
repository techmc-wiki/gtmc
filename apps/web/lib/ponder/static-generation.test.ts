import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { createPonderResources, type PonderResourcesJson } from "@gtmc/ponder"
import { afterEach, describe, expect, test } from "vite-plus/test"

import { workspacePath } from "@/lib/workspace-paths"

import { generatePonderSceneAssets } from "./static-generation"

const FIXTURE_ROOT = workspacePath("packages", "ponder", "test", "fixtures")
const FIXTURE_NBT = readFileSync(path.join(FIXTURE_ROOT, "scene_1.nbt"))

const temporaryDirectories: string[] = []

function createWorkspace() {
  const root = mkdtempSync(path.join(os.tmpdir(), "gtmc-ponder-"))
  temporaryDirectories.push(root)

  const articlesPath = path.join(root, "articles")
  const artifactDir = path.join(root, "data", "articles")
  const outputDir = path.join(root, "public", "ponder")
  mkdirSync(articlesPath, { recursive: true })
  mkdirSync(artifactDir, { recursive: true })

  return { articlesPath, artifactDir, outputDir }
}

function writeArticlesFile(articlesPath: string, repoPath: string, contents: string | Uint8Array) {
  const filePath = path.join(articlesPath, repoPath)
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, contents)
}

function writeArtifact(artifactDir: string, name: string, content: string) {
  writeFileSync(path.join(artifactDir, name), JSON.stringify({ content }))
}

function loadPonderResources() {
  const json: PonderResourcesJson = JSON.parse(
    readFileSync(path.join(FIXTURE_ROOT, "mini-resources.json"), "utf-8"),
  )
  return createPonderResources(json)
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("generatePonderSceneAssets", () => {
  test("compiles referenced scenes and mirrors their structures", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArticlesFile(
      articlesPath,
      "scenes/demo.ponder.ts",
      `import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./scene_1.nbt",
  program(scene) {
    scene.title("test_scene", { en: "Test scene" })
    scene.idle(5)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
`,
    )
    writeArticlesFile(articlesPath, "scenes/scene_1.nbt", FIXTURE_NBT)
    writeArtifact(artifactDir, "demo.json", '::ponder{src="scenes/demo.ponder.ts"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.referenceCount).toBe(1)
    expect(result.compiledCount).toBe(1)
    expect(result.issues).toEqual([])

    const compiledPath = path.join(outputDir, "scenes/demo.ponder.js")
    expect(existsSync(compiledPath)).toBe(true)
    expect(readFileSync(compiledPath, "utf-8")).not.toMatch(/^\s*import\s/m)

    const mirroredPath = path.join(outputDir, "scenes/scene_1.nbt")
    expect(existsSync(mirroredPath)).toBe(true)
    expect(readFileSync(mirroredPath).equals(FIXTURE_NBT)).toBe(true)
  })

  test("rejects scene modules with runtime imports", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArticlesFile(
      articlesPath,
      "scenes/demo.ponder.ts",
      `import { readFileSync } from "node:fs"

export default {
  schematic: "./scene_1.nbt",
  program() {
    readFileSync
  },
}
`,
    )
    writeArtifact(artifactDir, "demo.json", '::ponder{src="scenes/demo.ponder.ts"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.compiledCount).toBe(0)
    expect(result.issues.map((issue) => issue.kind)).toEqual(["invalid-module"])
  })

  test("reports missing structures", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArticlesFile(
      articlesPath,
      "scenes/demo.ponder.ts",
      `import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./missing.nbt",
  program(scene) {
    scene.title("test_scene", { en: "Test scene" })
  },
} satisfies PonderStoryBoard
`,
    )
    writeArtifact(artifactDir, "demo.json", '::ponder{src="scenes/demo.ponder.ts"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.issues.map((issue) => issue.kind)).toEqual(["missing-file"])
  })

  test("reports scenes whose program throws", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArticlesFile(
      articlesPath,
      "scenes/demo.ponder.ts",
      `import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./scene_1.nbt",
  program() {
    throw new Error("boom")
  },
} satisfies PonderStoryBoard
`,
    )
    writeArticlesFile(articlesPath, "scenes/scene_1.nbt", FIXTURE_NBT)
    writeArtifact(artifactDir, "demo.json", '::ponder{src="scenes/demo.ponder.ts"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.issues.map((issue) => issue.kind)).toEqual(["scene-error"])
  })

  test("ignores scene directives in code samples", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArticlesFile(articlesPath, "scenes/demo.ponder.ts", "export default {}")
    writeArtifact(
      artifactDir,
      "guide.json",
      ["```markdown", '::ponder{src="scenes/demo.ponder.ts"}', "```"].join("\n"),
    )

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.referenceCount).toBe(0)
    expect(result.compiledCount).toBe(0)
    expect(existsSync(path.join(outputDir, "scenes"))).toBe(false)
  })

  test("reports traversal and external references", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArtifact(artifactDir, "article.json", '::ponder{src="../../etc/passwd.ponder.ts"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.referenceCount).toBe(0)
    expect(result.issues.map((issue) => issue.kind)).toEqual(["invalid-reference"])
  })

  test("reports unsupported formats", async () => {
    const { articlesPath, artifactDir, outputDir } = createWorkspace()
    writeArtifact(artifactDir, "article.json", '::ponder{src="data/farm.litematic"}')

    const result = await generatePonderSceneAssets({
      articlesPath,
      artifactDir,
      outputDir,
      resources: loadPonderResources(),
    })

    expect(result.referenceCount).toBe(0)
    expect(result.issues.map((issue) => issue.kind)).toEqual(["unsupported-format"])
  })
})

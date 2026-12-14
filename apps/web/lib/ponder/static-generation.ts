import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"

import { normalizeStoryBoards, type PonderResources, type PonderStoryBoard } from "@gtmc/ponder"
import { compileSceneModule, validateStoryBoard } from "@gtmc/ponder/authoring"
import { collectPonderReferences } from "@gtmc/preprocess/markdown/ponder-references"

import {
  isContained,
  isFile,
  listArtifactFiles,
  readArtifactContent,
} from "@/lib/content/artifact-files"
import { normalizeSchematicRepoPath } from "@/lib/schematic/assets"

import { resolvePonderModule } from "./assets"

export type PonderGenerationIssueKind =
  | "invalid-reference"
  | "unsupported-format"
  | "missing-file"
  | "invalid-module"
  | "scene-error"

export interface PonderGenerationIssue {
  kind: PonderGenerationIssueKind
  reference: string
  artifact: string
  message?: string
}

export interface PonderGenerationWarning {
  reference: string
  message: string
}

export interface PonderGenerationResult {
  referenceCount: number
  compiledCount: number
  issues: PonderGenerationIssue[]
  warnings: PonderGenerationWarning[]
}

interface ReferenceEntry {
  reference: string
  artifact: string
}

/**
 * Compile every `::ponder{src=...}` scene module referenced by a generated
 * article artifact, mirror the compiled module and its structures into the
 * static output, and run each scene once to surface authoring errors at build
 * time.
 */
export async function generatePonderSceneAssets({
  articlesPath,
  artifactDir,
  outputDir,
  resources,
}: {
  articlesPath: string
  artifactDir: string
  outputDir: string
  resources: PonderResources
}): Promise<PonderGenerationResult> {
  const references = new Map<string, ReferenceEntry>()
  const issues: PonderGenerationIssue[] = []
  const warnings: PonderGenerationWarning[] = []

  for (const artifactPath of listArtifactFiles(artifactDir)) {
    const artifact = readArtifactContent(artifactPath)
    if (artifact === null) continue
    const artifactLabel = path.relative(artifactDir, artifactPath)

    for (const reference of collectPonderReferences(artifact)) {
      const resolved = resolvePonderModule(reference)
      if (!resolved) {
        const repoPath = normalizeSchematicRepoPath(reference)
        issues.push({
          kind: repoPath ? "unsupported-format" : "invalid-reference",
          reference,
          artifact: artifactLabel,
        })
        continue
      }
      if (!references.has(resolved.repoPath)) {
        references.set(resolved.repoPath, { reference, artifact: artifactLabel })
      }
    }
  }

  fs.rmSync(outputDir, { recursive: true, force: true })
  fs.mkdirSync(outputDir, { recursive: true })
  // Compiled modules are ESM; this lets the build import them from disk while
  // the same files are served statically to the browser.
  fs.writeFileSync(path.join(outputDir, "package.json"), '{"type":"module"}\n')

  const results = await Promise.all(
    [...references].map(([repoPath, entry]) =>
      processReference({ articlesPath, outputDir, resources, repoPath, entry }),
    ),
  )

  let compiledCount = 0
  for (const result of results) {
    if (result.compiled) compiledCount++
    issues.push(...result.issues)
    warnings.push(...result.warnings)
  }

  return { referenceCount: references.size, compiledCount, issues, warnings }
}

interface ReferenceResult {
  compiled: boolean
  issues: PonderGenerationIssue[]
  warnings: PonderGenerationWarning[]
}

async function processReference({
  articlesPath,
  outputDir,
  resources,
  repoPath,
  entry,
}: {
  articlesPath: string
  outputDir: string
  resources: PonderResources
  repoPath: string
  entry: ReferenceEntry
}): Promise<ReferenceResult> {
  const issues: PonderGenerationIssue[] = []
  const warnings: PonderGenerationWarning[] = []

  const sourcePath = path.join(articlesPath, repoPath)
  if (!isContained(articlesPath, sourcePath) || !isFile(sourcePath)) {
    return { compiled: false, issues: [{ ...entry, kind: "missing-file" }], warnings }
  }

  let compiled: string
  try {
    compiled = compileSceneModule(fs.readFileSync(sourcePath, "utf-8"), repoPath)
  } catch (error) {
    return {
      compiled: false,
      issues: [{ ...entry, kind: "invalid-module", message: messageOf(error) }],
      warnings,
    }
  }

  const outputPath = path.join(outputDir, repoPath.replace(/\.ts$/, ".js"))
  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, compiled)

  let loadedModule: { default?: unknown }
  try {
    // The specifier is only known after compiling the authored file, and the
    // query string busts Node's module cache between build runs.
    loadedModule = (await import(`${pathToFileURL(outputPath).href}?v=${Date.now()}`)) as {
      default?: unknown
    }
  } catch (error) {
    return {
      compiled: false,
      issues: [{ ...entry, kind: "invalid-module", message: messageOf(error) }],
      warnings,
    }
  }

  let storyBoards
  try {
    storyBoards = normalizeStoryBoards(loadedModule.default)
  } catch (error) {
    return {
      compiled: false,
      issues: [{ ...entry, kind: "invalid-module", message: messageOf(error) }],
      warnings,
    }
  }

  for (const storyBoard of storyBoards) {
    processStoryBoard({
      articlesPath,
      outputDir,
      resources,
      repoPath,
      entry,
      storyBoard,
      issues,
      warnings,
    })
  }

  return { compiled: true, issues, warnings }
}

function processStoryBoard({
  articlesPath,
  outputDir,
  resources,
  repoPath,
  entry,
  storyBoard,
  issues,
  warnings,
}: {
  articlesPath: string
  outputDir: string
  resources: PonderResources
  repoPath: string
  entry: ReferenceEntry
  storyBoard: PonderStoryBoard
  issues: PonderGenerationIssue[]
  warnings: PonderGenerationWarning[]
}): void {
  const sceneDirectory = path.posix.dirname(repoPath)
  const schematicPath = path.posix.normalize(path.posix.join(sceneDirectory, storyBoard.schematic))
  const schematicRepoPath = normalizeSchematicRepoPath(schematicPath)
  if (!schematicRepoPath || !schematicRepoPath.endsWith(".nbt")) {
    issues.push({
      ...entry,
      kind: "invalid-reference",
      message: `Invalid structure path '${storyBoard.schematic}'`,
    })
    return
  }

  const schematicSource = path.join(articlesPath, schematicRepoPath)
  if (!isContained(articlesPath, schematicSource) || !isFile(schematicSource)) {
    issues.push({
      ...entry,
      kind: "missing-file",
      message: `Missing structure '${schematicRepoPath}'`,
    })
    return
  }

  const schematicTarget = path.join(outputDir, schematicRepoPath)
  if (!isContained(outputDir, schematicTarget)) {
    issues.push({ ...entry, kind: "invalid-reference" })
    return
  }

  const bytes = fs.readFileSync(schematicSource)
  fs.mkdirSync(path.dirname(schematicTarget), { recursive: true })
  fs.writeFileSync(schematicTarget, bytes)

  try {
    const result = validateStoryBoard(storyBoard, bytes, resources)
    for (const message of result.errors) {
      issues.push({ ...entry, kind: "scene-error", message })
    }
    for (const message of result.warnings) {
      warnings.push({ reference: repoPath, message })
    }
  } catch (error) {
    issues.push({ ...entry, kind: "scene-error", message: messageOf(error) })
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

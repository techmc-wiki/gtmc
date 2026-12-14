import fs from "node:fs"
import path from "node:path"

import { collectLitematicaReferences } from "@gtmc/preprocess/markdown/litematica-references"

import {
  isContained,
  isFile,
  listArtifactFiles,
  readArtifactContent,
} from "../content/artifact-files"
import { normalizeSchematicRepoPath } from "./assets"
import { isSchematicFileName } from "./formats"

export type SchematicGenerationIssueKind =
  | "invalid-reference"
  | "unsupported-format"
  | "missing-file"

export interface SchematicGenerationIssue {
  kind: SchematicGenerationIssueKind
  reference: string
  artifact: string
}

export interface SchematicGenerationResult {
  referenceCount: number
  copiedCount: number
  issues: SchematicGenerationIssue[]
}

/**
 * Mirror every schematic referenced by a generated article artifact into the
 * static output. Only build-time-known references are copied, so the deployed
 * asset set matches the pages that render the viewer.
 */
export function generateSchematicAssets({
  articlesPath,
  artifactDir,
  outputDir,
}: {
  articlesPath: string
  artifactDir: string
  outputDir: string
}): SchematicGenerationResult {
  const references = new Map<string, string>()
  const issues: SchematicGenerationIssue[] = []

  for (const artifactPath of listArtifactFiles(artifactDir)) {
    const artifact = readArtifactContent(artifactPath)
    if (artifact === null) continue
    const artifactLabel = path.relative(artifactDir, artifactPath)

    for (const reference of collectLitematicaReferences(artifact)) {
      const repoPath = normalizeSchematicRepoPath(reference)
      if (!repoPath) {
        issues.push({ kind: "invalid-reference", reference, artifact: artifactLabel })
        continue
      }
      if (!references.has(repoPath)) references.set(repoPath, artifactLabel)
    }
  }

  fs.rmSync(outputDir, { recursive: true, force: true })
  fs.mkdirSync(outputDir, { recursive: true })

  let copiedCount = 0
  for (const [repoPath, artifact] of references) {
    if (!isSchematicFileName(repoPath)) {
      issues.push({ kind: "unsupported-format", reference: repoPath, artifact })
      continue
    }

    const sourcePath = path.join(articlesPath, repoPath)
    if (!isContained(articlesPath, sourcePath) || !isFile(sourcePath)) {
      issues.push({ kind: "missing-file", reference: repoPath, artifact })
      continue
    }

    const targetPath = path.join(outputDir, repoPath)
    if (!isContained(outputDir, targetPath)) {
      issues.push({ kind: "invalid-reference", reference: repoPath, artifact })
      continue
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    fs.copyFileSync(sourcePath, targetPath)
    copiedCount++
  }

  return { referenceCount: references.size, copiedCount, issues }
}

import fs from "node:fs"
import path from "node:path"

import { compile, objectPath, type GraphPublication, type Publication } from "@gtmc/microtiming"
import { assertStatesSupported, type BranchCores, publicationOf } from "@gtmc/microtiming/ponder"
import type { PonderResources } from "@gtmc/ponder"
import { collectLitematicaReferences } from "@gtmc/preprocess/markdown/litematica-references"

import { isContained, listArtifactFiles, readArtifactContent } from "../content/artifact-files"
import { normalizeSchematicRepoPath } from "../schematic/assets"
import type { MicrotimingIndex } from "./microtiming-index"

export interface MicrotimingGenerationResult {
  referenceCount: number
  index: MicrotimingIndex
}

function collectReferences(artifactDir: string): Set<string> {
  const references = new Set<string>()
  for (const artifactPath of listArtifactFiles(artifactDir)) {
    const content = readArtifactContent(artifactPath)
    if (content === null) continue
    for (const reference of collectLitematicaReferences(content)) {
      const repoPath = normalizeSchematicRepoPath(reference)
      if (repoPath !== null) references.add(repoPath)
    }
  }
  return references
}

function branchCoresOf({ manifest, cores }: GraphPublication): Map<string, BranchCores> {
  const branchCores = new Map<string, BranchCores>()
  for (const [branchId, branch] of Object.entries(manifest.branches)) {
    const lowerRef = "track" in branch ? branch.track.core : branch.doorTracks.lower.core
    const lower = cores.get(lowerRef.sha256)
    if (!lower) throw new Error(`branch ${branchId}: lower core ${lowerRef.sha256} is missing`)
    if ("track" in branch) {
      branchCores.set(branchId, { lower, upper: null })
    } else {
      const upperRef = branch.doorTracks.upper.core
      const upper = cores.get(upperRef.sha256)
      if (!upper) throw new Error(`branch ${branchId}: upper core ${upperRef.sha256} is missing`)
      branchCores.set(branchId, { lower, upper })
    }
  }
  return branchCores
}

export function generateMicrotimingAssets({
  articlesPath,
  artifactDir,
  outputDir,
  resources,
}: {
  articlesPath: string
  artifactDir: string
  outputDir: string
  resources: PonderResources
}): MicrotimingGenerationResult {
  fs.rmSync(outputDir, { recursive: true, force: true })
  fs.mkdirSync(outputDir, { recursive: true })

  const references = collectReferences(artifactDir)
  const written = new Set<string>()
  const index: MicrotimingIndex = {}
  for (const repoPath of references) {
    const extension = path.extname(repoPath)
    if (extension.toLowerCase() !== ".litematic") continue
    const blueprintPath = path.join(articlesPath, repoPath)
    if (!isContained(articlesPath, blueprintPath)) continue
    const basePath = blueprintPath.slice(0, -extension.length)
    const interactionPath = `${basePath}.interaction.json`
    if (!fs.existsSync(interactionPath)) continue

    let publication: Publication
    try {
      const presentationPath = `${basePath}.presentation.json`
      publication = compile({
        blueprint: fs.readFileSync(blueprintPath),
        sidecar: fs.readFileSync(interactionPath),
        ...(fs.existsSync(presentationPath)
          ? { presentation: fs.readFileSync(presentationPath) }
          : {}),
      })
      if ("cores" in publication) {
        assertStatesSupported(
          publicationOf(
            repoPath,
            publication.manifest,
            publication.cells,
            new Map(),
            branchCoresOf(publication),
          ),
          resources,
        )
      }
    } catch (error) {
      index[repoPath] = { error: error instanceof Error ? error.message : String(error) }
      continue
    }

    for (const object of publication.objects.values()) {
      const relativePath = objectPath(object)
      if (written.has(relativePath)) continue
      const targetPath = path.join(outputDir, relativePath)
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      fs.writeFileSync(targetPath, object.bytes)
      written.add(relativePath)
    }
    index[repoPath] = { manifest: publication.manifestRef.sha256 }
  }
  return { referenceCount: references.size, index }
}

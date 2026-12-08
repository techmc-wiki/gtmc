/**
 * Build-time validation for every simulation input under `content/articles`.
 *
 * Each `<name>.interaction.json` is compiled with its sibling
 * `<name>.litematic` and optional `<name>.presentation.json`, then every block
 * state in the resulting publication is parsed against the baked ponder
 * registry. A state the reader's renderer cannot build fails the build here
 * instead of on a page.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { compile, type Publication } from "@gtmc/microtiming"
import {
  type BranchCores,
  type SimPublication,
  assertStatesSupported,
  publicationOf,
} from "@gtmc/microtiming/ponder"
import { createPonderResources, type PonderResources, type PonderResourcesJson } from "@gtmc/ponder"

import { getWorkspaceRoot, workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

export interface SimulationInput {
  /** Workspace-relative interaction file, used to name failures. */
  file: string
  sidecar: Uint8Array
  /** Absent when the sibling `.litematic` is missing; reported as a failure. */
  blueprint?: Uint8Array
  presentation?: Uint8Array
}

export interface SimulationFailure {
  file: string
  message: string
}

export interface SimulationCheckResult {
  checked: number
  failures: SimulationFailure[]
}

const INTERACTION_SUFFIX = ".interaction.json"
const PRESENTATION_SUFFIX = ".presentation.json"
const LITEMATIC_SUFFIX = ".litematic"

/** Branch cores keyed by branch id, both halves when the branch is a door. */
function branchCoresOf(publication: Publication): Map<string, BranchCores> {
  const cores = new Map<string, BranchCores>()
  for (const [branchId, branch] of Object.entries(publication.manifest.branches)) {
    if ("track" in branch) {
      const lower = publication.cores.get(branch.track.core.sha256)
      if (!lower) {
        throw new Error(`branch ${branchId}: lower core ${branch.track.core.sha256} is missing`)
      }
      cores.set(branchId, { lower, upper: null })
      continue
    }

    const lower = publication.cores.get(branch.doorTracks.lower.core.sha256)
    const upper = publication.cores.get(branch.doorTracks.upper.core.sha256)
    if (!lower) {
      throw new Error(
        `branch ${branchId}: lower core ${branch.doorTracks.lower.core.sha256} is missing`,
      )
    }
    if (!upper) {
      throw new Error(
        `branch ${branchId}: upper core ${branch.doorTracks.upper.core.sha256} is missing`,
      )
    }
    cores.set(branchId, { lower, upper })
  }
  return cores
}

function publicationOfInput(input: SimulationInput, blueprint: Uint8Array): SimPublication {
  const publication = compile({
    blueprint,
    sidecar: input.sidecar,
    ...(input.presentation ? { presentation: input.presentation } : {}),
  })
  return publicationOf(
    input.file,
    publication.manifest,
    publication.cells,
    branchCoresOf(publication),
  )
}

/**
 * Compiles every input and validates its states, collecting all failures.
 *
 * Pure over its inputs so the walk and the reporting can live in `main()`.
 * Each failure names the workspace-relative interaction file it came from.
 */
export function checkSimulationInputs({
  files,
  resources,
}: {
  files: readonly SimulationInput[]
  resources: PonderResources
}): SimulationCheckResult {
  const failures: SimulationFailure[] = []

  for (const input of files) {
    const { blueprint } = input
    if (!blueprint) {
      const name = path.basename(input.file).slice(0, -INTERACTION_SUFFIX.length)
      failures.push({
        file: input.file,
        message: `sibling ${name}${LITEMATIC_SUFFIX} is missing`,
      })
      continue
    }

    try {
      assertStatesSupported(publicationOfInput(input, blueprint), resources)
    } catch (error) {
      failures.push({ file: input.file, message: describeError(error) })
    }
  }

  return { checked: files.length, failures }
}

function findInteractionFiles(directory: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      found.push(...findInteractionFiles(entryPath))
    } else if (entry.isFile() && entry.name.endsWith(INTERACTION_SUFFIX)) {
      found.push(entryPath)
    }
  }
  return found
}

function inputOf(interactionPath: string): SimulationInput {
  const directory = path.dirname(interactionPath)
  const name = path.basename(interactionPath).slice(0, -INTERACTION_SUFFIX.length)
  const blueprintPath = path.join(directory, `${name}${LITEMATIC_SUFFIX}`)
  const presentationPath = path.join(directory, `${name}${PRESENTATION_SUFFIX}`)

  return {
    file: path.relative(getWorkspaceRoot(), interactionPath),
    sidecar: readFileSync(interactionPath),
    ...(existsSync(blueprintPath) ? { blueprint: readFileSync(blueprintPath) } : {}),
    ...(existsSync(presentationPath) ? { presentation: readFileSync(presentationPath) } : {}),
  }
}

function loadResources(): PonderResources {
  const resourcesPath = path.join(process.cwd(), "public", "ponder-assets", "resources.json")
  const json: PonderResourcesJson = JSON.parse(readFileSync(resourcesPath, "utf-8"))
  return createPonderResources(json)
}

const logger = createLogger("sim-states")

function main(): void {
  const interactionPaths = findInteractionFiles(workspacePath("content", "articles")).toSorted()
  const result = checkSimulationInputs({
    files: interactionPaths.map(inputOf),
    resources: loadResources(),
  })

  const detail =
    result.failures.length > 0
      ? result.failures.map((failure) => `${failure.file}: ${failure.message}`).join("\n")
      : undefined

  logger.event(
    "sim-states.checked",
    { files: result.checked, failures: result.failures.length },
    detail,
  )

  if (result.failures.length > 0) process.exit(1)
}

try {
  main()
} catch (error) {
  logger.error("sim-states.failed", {}, describeError(error))
  process.exit(1)
}

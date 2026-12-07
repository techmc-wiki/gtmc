import { stripTypeScriptTypes } from "node:module"

import type { PonderStoryBoard } from "../api"
import type { PonderResources } from "../assets/resources"
import { PonderError } from "../errors"
import type { LocalizedText } from "../i18n"
import { buildSectionMesh } from "../mesh"
import { readStructure } from "../nbt/structure"
import { createScene, type PonderScene } from "../scene/scene"
import { Selection } from "../world/selection"

export { normalizeStoryBoards } from "../api"

/** File names the content build treats as Ponder scene modules. */
export const PONDER_SCENE_FILE_RE = /\.ponder\.(ts|js)$/

const RUNTIME_IMPORT_PATTERNS: readonly RegExp[] = [
  /^\s*import\s/m,
  /\bimport\s*\(/,
  /\brequire\s*\(/,
  /^\s*export\s+[^;]*\bfrom\s/m,
]

const RUNTIME_IMPORT_MESSAGE = "Scene modules may only use `import type`; found a runtime import"

/**
 * Strips TypeScript syntax from a scene module so the build can execute it.
 *
 * Scene modules are standalone: after types are removed they may not import or
 * require anything, because the build and the browser evaluate them in place.
 */
export function compileSceneModule(source: string, fileName: string): string {
  const compiled = fileName.endsWith(".ts")
    ? stripTypeScriptTypes(source, { mode: "strip" })
    : source

  if (RUNTIME_IMPORT_PATTERNS.some((pattern) => pattern.test(compiled))) {
    throw new PonderError(RUNTIME_IMPORT_MESSAGE)
  }

  return compiled
}

export interface StoryBoardValidation {
  errors: string[]
  warnings: string[]
}

const VALIDATION_TICK_LIMIT = 12000
const VALIDATION_GRACE_TICKS = 600

/**
 * Runs a scene to completion and reports authoring problems without throwing.
 *
 * Structure-level problems (unknown blocks, ignored entities) are warnings
 * because modded schematics should still preview. A scene that cannot finish,
 * a program that throws, or an invalid block state are errors.
 */
export function validateStoryBoard(
  entry: PonderStoryBoard,
  nbtBytes: Uint8Array,
  resources: PonderResources,
): StoryBoardValidation {
  const errors: string[] = []
  const warnings: string[] = []

  let scene: PonderScene
  try {
    const template = readStructure(nbtBytes, resources)

    for (const id of template.unknownBlocks) {
      warnings.push(`Unsupported block '${id}' renders as empty`)
    }
    if (template.ignoredEntityCount > 0) {
      warnings.push(`${template.ignoredEntityCount} entities in the structure are ignored`)
    }

    scene = createScene(entry, template, resources)
    scene.begin()

    const run = runToEnd(scene)
    if (run === "cap") errors.push("Scene does not finish within 10 minutes")
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error))
    return { errors, warnings }
  }

  if (!hasTitle(scene.title)) warnings.push("Scene has no title")

  collectSectionWarnings(scene, resources, errors, warnings)

  return { errors, warnings }
}

/**
 * Ticks until the scene reports completion, the soft budget expires, or the
 * hard ten-minute cap is reached.
 *
 * `totalTime` grows while blocking instructions are scheduled, so the soft
 * budget is recomputed every tick. A scene that keeps scheduling work forever
 * is cut off instead of hanging the build.
 */
function runToEnd(scene: PonderScene): "finished" | "cap" {
  let elapsed = 0

  while (!scene.finished) {
    if (elapsed >= VALIDATION_TICK_LIMIT) return "cap"
    if (elapsed >= scene.totalTime + VALIDATION_GRACE_TICKS) break
    scene.tick()
    elapsed += 1
  }

  return "finished"
}

function collectSectionWarnings(
  scene: PonderScene,
  resources: PonderResources,
  errors: string[],
  warnings: string[],
): void {
  for (const element of scene.elements) {
    if (!isVisibleSection(element)) continue

    try {
      appendMeshWarnings(buildSectionMesh(scene.level, element.selection, resources), warnings)
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }
}

interface VisibleSection {
  readonly visible: boolean
  readonly selection: Selection
}

function isVisibleSection(value: unknown): value is VisibleSection {
  if (typeof value !== "object" || value === null) return false
  return (
    "visible" in value &&
    value.visible === true &&
    "selection" in value &&
    value.selection instanceof Selection
  )
}

/**
 * `buildSectionMesh` reports blocks it had to skip; accept the warnings whether
 * they are attached to the mesh result or returned directly.
 */
function appendMeshWarnings(result: unknown, warnings: string[]): void {
  if (typeof result !== "object" || result === null || !("warnings" in result)) return
  const value = result.warnings
  if (!Array.isArray(value)) return

  for (const warning of value) {
    if (typeof warning === "string") warnings.push(warning)
  }
}

function hasTitle(title: LocalizedText | undefined): boolean {
  if (title === undefined) return false
  if (typeof title === "string") return title.trim().length > 0
  return Object.values(title).some((value) => typeof value === "string" && value.trim().length > 0)
}

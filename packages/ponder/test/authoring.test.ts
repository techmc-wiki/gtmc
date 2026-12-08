import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  createPonderResources,
  normalizeStoryBoards,
  PonderError,
  type PonderResourcesJson,
} from "@gtmc/ponder"
import { compileSceneModule, validateStoryBoard } from "@gtmc/ponder/authoring"
import { describe, expect, test } from "vite-plus/test"

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url))
const EXAMPLES_DIR = path.join(TEST_DIR, "..", "examples")

const resources = createPonderResources(
  JSON.parse(
    readFileSync(path.join(TEST_DIR, "fixtures", "mini-resources.json"), "utf-8"),
  ) as PonderResourcesJson,
)

const TYPED_MODULE = [
  'import type { PonderStoryBoard } from "@gtmc/ponder"',
  "",
  'export default { schematic: "./a.nbt", program() {} } satisfies PonderStoryBoard',
].join("\n")

const RUNTIME_IMPORT_MODULE = ['import { x } from "y"', "", "export default { x }"].join("\n")

/** Evaluates the compiled module's default export without a module loader. */
function evaluateDefaultExport(source: string): unknown {
  const body = source.replace(/^[ \t]*export default\s+/m, "return ")
  return new Function(body)()
}

describe("compileSceneModule", () => {
  test("strips type-only imports and satisfies expressions", () => {
    const compiled = compileSceneModule(TYPED_MODULE, "a.ponder.ts")

    expect(compiled).not.toContain("import")
    expect(compiled).not.toContain("satisfies")
  })

  test("rejects runtime imports", () => {
    expect(() => compileSceneModule(RUNTIME_IMPORT_MODULE, "a.ponder.ts")).toThrow(PonderError)
    expect(() => compileSceneModule(RUNTIME_IMPORT_MODULE, "a.ponder.ts")).toThrow(/runtime import/)
  })
})

describe("validateStoryBoard", () => {
  test("accepts the coordinates example", () => {
    const source = readFileSync(path.join(EXAMPLES_DIR, "coordinates.ponder.ts"), "utf-8")
    const compiled = compileSceneModule(source, "coordinates.ponder.ts")
    const entries = normalizeStoryBoards(evaluateDefaultExport(compiled))
    const structure = readFileSync(path.join(EXAMPLES_DIR, "scene_1.nbt"))

    expect(entries).toHaveLength(1)

    const result = validateStoryBoard(entries[0], structure, resources)

    expect(result.errors).toEqual([])
  })
})

import { readFileSync } from "node:fs"
import path from "node:path"

import * as nuc from "nucleation"
import { expect, test } from "vite-plus/test"

import { loadSchematicByFileName } from "./formats"

test("loads the placed blocks in a Java structure .nbt file", () => {
  const fixture = path.join(__dirname, "../../../../packages/ponder/test/fixtures/scene_1.nbt")
  const schematic = loadSchematicByFileName(nuc, path.basename(fixture), [...readFileSync(fixture)])

  expect(schematic.blockCount()).toBe(46)
})

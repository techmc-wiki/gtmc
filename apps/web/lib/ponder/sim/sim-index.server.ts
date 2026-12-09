// eslint-disable-next-line import/no-unassigned-import -- Prevent filesystem access in browser bundles.
import "server-only"
import fs from "node:fs"
import path from "node:path"

import type { SimIndex } from "./sim-index"

let index: SimIndex | undefined

export function getSimIndex(): SimIndex {
  if (index !== undefined) return index

  try {
    const text = fs.readFileSync(path.join(process.cwd(), "data", "sim-index.json"), "utf-8")
    index = JSON.parse(text) as SimIndex
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error
    index = {}
  }
  return index
}

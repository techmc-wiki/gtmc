// eslint-disable-next-line import/no-unassigned-import -- Prevent filesystem access in browser bundles.
import "server-only"
import fs from "node:fs"
import path from "node:path"

import type { MicrotimingIndex } from "./microtiming-index"

let index: MicrotimingIndex | undefined

/** Production reads the index once; development rereads it, since `generate-microtiming-assets` replaces it and prunes old objects. */
export function getMicrotimingIndex(): MicrotimingIndex {
  if (index !== undefined && process.env.NODE_ENV === "production") return index

  try {
    const text = fs.readFileSync(
      path.join(process.cwd(), "data", "microtiming-index.json"),
      "utf-8",
    )
    index = JSON.parse(text) as MicrotimingIndex
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error
    index = {}
  }
  return index
}

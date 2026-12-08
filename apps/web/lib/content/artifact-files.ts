import fs from "node:fs"
import path from "node:path"

/** Recursively list generated article artifacts (`.json` files). */
export function listArtifactFiles(directory: string): string[] {
  const files: string[] = []
  const pending = [directory]

  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) continue

    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        pending.push(entryPath)
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        files.push(entryPath)
      }
    }
  }

  return files.toSorted()
}

/** Read the Markdown source stored in a generated article artifact. */
export function readArtifactContent(filePath: string): string | null {
  const artifact: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"))
  if (typeof artifact !== "object" || artifact === null) return null
  if (!("content" in artifact)) return null

  return typeof artifact.content === "string" ? artifact.content : null
}

/** Whether `target` resolves strictly inside `root`. */
export function isContained(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

export function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

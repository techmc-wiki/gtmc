import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

import { getWorkspaceRoot, workspacePath } from "@/lib/workspace-paths"

// rehype-katex renders the markup but ships no stylesheet, so the app imports
// KaTeX's own. Copying it from the renderer's own dependency tree means the
// stylesheet always matches the markup: upgrading the renderer carries KaTeX
// with it, with no declared version to keep in step.
const target = path.join(import.meta.dirname, "..", ".katex")
const rendererRequire = createRequire(
  createRequire(workspacePath("packages/ssg/package.json")).resolve("rehype-katex"),
)
const katexDir = path.dirname(rendererRequire.resolve("katex/package.json"))
function readVersion(manifest: string): string {
  const parsed: unknown = JSON.parse(readFileSync(manifest, "utf8"))
  if (!parsed || typeof parsed !== "object" || !("version" in parsed)) {
    throw new Error(`no version in ${manifest}`)
  }
  const { version } = parsed
  if (typeof version !== "string") throw new Error(`no version in ${manifest}`)
  return version
}

const version = readVersion(path.join(katexDir, "package.json"))
const marker = path.join(target, ".version")

if (existsSync(marker) && readFileSync(marker, "utf8").trim() === version) {
  process.stdout.write(`katex ${version} stylesheet is current\n`)
  process.exit(0)
}

rmSync(target, { recursive: true, force: true })
mkdirSync(path.join(target, "fonts"), { recursive: true })
cpSync(path.join(katexDir, "dist", "katex.min.css"), path.join(target, "katex.min.css"))
cpSync(path.join(katexDir, "dist", "fonts"), path.join(target, "fonts"), { recursive: true })
writeFileSync(marker, `${version}\n`)
process.stdout.write(
  `katex ${version} stylesheet synced from ${path.relative(getWorkspaceRoot(), katexDir)}\n`,
)

import { execFile } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { promisify } from "node:util"

import { createMermaid, type FontTable, type InitializeConfig, type Mermaid } from "mermaid"
import mermaidPackage from "mermaid/package.json"

import { workspacePath } from "@/lib/workspace-paths"

import { toTypstRootPath, writeFileAtomic } from "./artifacts"

const FONT_FAMILY = "Geist, Noto Sans SC, sans-serif"
const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: "strict",
  deterministic: true,
  // Typst needs literal colours, not references to CSS variables on the SVG root.
  output: { cssVariables: false },
  theme: "base",
  fontFamily: FONT_FAMILY,
  themeVariables: {
    background: "#ffffff",
    fontFamily: FONT_FAMILY,
    primaryColor: "#fcfbf8",
    primaryTextColor: "#20283c",
    primaryBorderColor: "#4a5468",
    lineColor: "#4a5468",
    secondaryColor: "#c9cfdd",
    tertiaryColor: "#f5f4ef",
    edgeLabelBackground: "#ffffff",
  },
} satisfies InitializeConfig

// Mermaid measures CJK characters as one em. Generate Latin advances from the
// same pinned Geist faces that Typst embeds, once per build with cache misses.
async function createRenderer() {
  const manifest = createRequire(import.meta.url).resolve("mermaid/package.json")
  const cli = path.resolve(path.dirname(manifest), mermaidPackage.bin.mermaid)
  const fonts = workspacePath("tools", "pdf", "fonts")
  const { stdout } = await promisify(execFile)(process.execPath, [
    cli,
    "font-table",
    path.join(fonts, "Geist-Regular.ttf"),
    "--bold",
    path.join(fonts, "Geist-SemiBold.ttf"),
    "--family",
    "Geist",
  ])
  const geist: FontTable = JSON.parse(stdout)
  const renderer = createMermaid()
  renderer.initialize({ ...MERMAID_CONFIG, fontTables: [geist] })
  return renderer
}

let renderer: Promise<Mermaid> | undefined

/** Render standalone SVGs with native text and return their Typst root-relative paths. */
export async function renderMermaidSvgs(
  sources: string[],
  opts: { outDir: string; cacheDir: string },
): Promise<Map<string, { path: string }>> {
  const result = new Map<string, { path: string }>()
  if (sources.length === 0) return result

  await fs.promises.mkdir(opts.cacheDir, { recursive: true })
  await fs.promises.mkdir(opts.outDir, { recursive: true })

  const inputs = crypto
    .createHash("sha256")
    .update(mermaidPackage.version)
    .update(JSON.stringify(MERMAID_CONFIG))
    .update(await fs.promises.readFile(workspacePath("tools", "pdf", "fonts.lock.json")))
  for (const source of sources) {
    if (result.has(source)) continue
    // Mermaid prints unsupported HTML wrappers as literal text in SVG labels.
    const text = source.replaceAll(/<\/pre>|<pre>/g, "")
    const key = inputs.copy().update(text).digest("hex")
    const cached = path.join(opts.cacheDir, `${key}.svg`)
    if (!fs.existsSync(cached)) {
      renderer ??= createRenderer()
      const { svg } = await (await renderer).render("gtmc-diagram", text)
      await writeFileAtomic(cached, toStandaloneSvg(svg))
    }

    const output = path.join(opts.outDir, `${key}.svg`)
    await fs.promises.copyFile(cached, output)
    result.set(source, { path: toTypstRootPath(output) })
  }
  return result
}

/** Replace Mermaid's responsive sizing with absolute dimensions for Typst. */
function toStandaloneSvg(svg: string): string {
  const open = /<svg\b[^>]*>/.exec(svg)
  if (!open) throw new Error("Mermaid returned no <svg> root")
  const viewBox = /viewBox="([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)"/.exec(open[0])
  if (!viewBox) throw new Error("Mermaid <svg> root has no viewBox")
  const width = Number(viewBox[3])
  const height = Number(viewBox[4])

  const root = open[0]
    .replace(/\swidth="[^"]*"/, "")
    .replace(/\sheight="[^"]*"/, "")
    .replace(/\sstyle="[^"]*"/, "")
    .replace("<svg", `<svg width="${width}" height="${height}"`)

  const body = svg.slice(open.index + open[0].length)
  if (/<foreignObject\b/.test(body)) {
    throw new Error("Mermaid emitted foreignObject labels; Typst cannot render them")
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svg.slice(0, open.index)}${root}${body}`
}

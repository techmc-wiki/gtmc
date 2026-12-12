import fs from "node:fs"
import path from "node:path"

import { workspacePath } from "@/lib/workspace-paths"

const GLOBALS_CSS = workspacePath("apps", "web", "app", "globals.css")

const ANSI_NAMES = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "bright-black",
  "bright-red",
  "bright-green",
  "bright-yellow",
  "bright-blue",
  "bright-magenta",
  "bright-cyan",
  "bright-white",
] as const

const COLOR_TOKENS = [
  { css: "--palette-canvas", key: "bg" },
  { css: "--palette-ink-muted", key: "main" },
  { css: "--palette-ink", key: "main-dark" },
  { css: "--palette-fill", key: "accent" },
  { css: "--palette-hairline", key: "line" },
  { css: "--palette-deep-dive", key: "advanced" },
  { css: "--palette-interactive", key: "signal" },
  { css: "--palette-canvas", key: "signal-ink" },
  { css: "--palette-raised", key: "surface" },
] as const

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

/** Declarations of the block matched by `selector`, without comments. */
function blockDeclarations(css: string, selector: RegExp, label: string): Map<string, string> {
  const match = selector.exec(css)
  if (!match) throw new Error(`No ${label} block in ${GLOBALS_CSS}`)

  const open = match.index + match[0].length
  let depth = 1
  let close = open
  while (depth > 0) {
    if (close >= css.length) {
      throw new Error(`Unclosed ${label} block in ${GLOBALS_CSS}`)
    }
    const char = css[close]
    if (char === "{") depth += 1
    if (char === "}") depth -= 1
    close += 1
  }
  const body = css.slice(open, close - 1)

  const declarations = new Map<string, string>()
  for (const [, name, value] of body.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    declarations.set(name, value.trim())
  }
  return declarations
}

/** Declarations of `:root` (light palette) merged with the first plain `@theme` block (ANSI colours). */
function lightDeclarations(css: string): Map<string, string> {
  const withoutComments = css.replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const declarations = blockDeclarations(withoutComments, /(^|\n):root\s*\{/, ":root")
  for (const [name, value] of blockDeclarations(withoutComments, /(^|\n)@theme\s*\{/, "@theme")) {
    declarations.set(name, value)
  }
  return declarations
}

function requireColor(declarations: Map<string, string>, name: string): string {
  const value = declarations.get(name)
  if (value === undefined) {
    throw new Error(`Missing ${name} in the light declarations of ${GLOBALS_CSS}`)
  }
  if (!HEX_COLOR.test(value)) {
    throw new Error(`${name} is not a #rrggbb colour: ${value}`)
  }
  return value
}

/**
 * Writes `#let tokens = (...)` for the Typst template: the light theme colours
 * from `globals.css`, plus an `ansi` dictionary for code-block colours.
 */
export async function writeTokensTypst(outFile: string): Promise<void> {
  const declarations = lightDeclarations(await fs.promises.readFile(GLOBALS_CSS, "utf-8"))

  const colors = COLOR_TOKENS.map(
    ({ css, key }) => `${key}: rgb("${requireColor(declarations, css)}")`,
  )
  const ansi = ANSI_NAMES.map(
    (name) => `${name}: rgb("${requireColor(declarations, `--color-ansi-${name}`)}")`,
  )

  const body = [...colors, `ansi: (${ansi.join(", ")})`].join(", ")
  await fs.promises.mkdir(path.dirname(outFile), { recursive: true })
  await fs.promises.writeFile(outFile, `#let tokens = (${body})\n`)
}

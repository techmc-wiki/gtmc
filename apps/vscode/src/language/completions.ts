import { isReadmeLocaleFile } from "@gtmc/preprocess/articles/source-files"
import { ANSI_COLOR_NAMES } from "@gtmc/preprocess/markdown/ansi-colors"
import {
  DEFAULT_MAPPING_NAME,
  DEFAULT_MINECRAFT_VERSION,
} from "@gtmc/preprocess/markdown/code-provenance"

import type { Article } from "./article"

const javaFields = {
  mc: DEFAULT_MINECRAFT_VERSION,
  mapping: DEFAULT_MAPPING_NAME,
  decompiler: "vineflower",
  file: "net/minecraft/Class.java",
  lines: "1-10",
}
const inline = ["hidden", ...ANSI_COLOR_NAMES].map((name) => ({
  label: `:${name}`,
  body: `:${name}[\${1:text}]`,
}))
const callouts = ["TIP", "IMPORTANT", "WARNING", "CRASH", "CORRUPTION"]
const viewer = {
  litematica: 'url="${1}"',
  ponder: 'src="${1}"',
}

const patterns = {
  article: "**/*.{md,litematic}",
  source: "**/*.md",
  image: "**/*.{png,jpg,jpeg,webp,gif,svg,avif,bmp,PNG,JPG,JPEG,GIF}",
  litematica: "**/*.litematic",
  ponder: "**/*.ponder.{ts,js}",
}

interface FileRequest {
  start: number
  glob: string
  kind: keyof typeof patterns
  syntax: "markdown" | "wiki" | "yaml" | "directive"
  rooted: boolean
  quote: string
  /** Text to insert before the path. */
  lead: string
}
interface Snippets {
  start: number
  items: { label: string; body: string }[]
}

export function complete(
  article: Article,
  prefix: string,
  offset: number,
  next: string,
  trigger?: string,
): FileRequest | Snippets | undefined {
  const { metadata } = article
  function files(
    kind: FileRequest["kind"],
    syntax: FileRequest["syntax"],
    path: string,
    quote = "",
  ): FileRequest | undefined {
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(path)) return
    return {
      kind,
      syntax,
      glob: patterns[kind],
      start: offset - path.length,
      rooted: path.startsWith("/"),
      quote,
      lead: "",
    }
  }

  if (metadata && metadata.start > 0 && offset <= metadata.end) {
    if (offset < metadata.start) return
    const value = /^(translates|[ \t]+src):(\s*)(["']?)([^"']*)$/.exec(prefix)
    if (value) {
      const [, key, space, quote, path] = value
      const source = key === "translates"
      if (!metadata.fields.includes(source ? "translates" : "banner")) return
      const plan = files(source ? "source" : "image", "yaml", path, quote)
      if (!plan || space) return plan
      // YAML reads "key:value" as plain text. Insert the missing space, before any opening quote.
      return { ...plan, start: plan.start - quote.length, lead: ` ${quote}` }
    }
    if (!/^[a-z-]*$/.test(prefix)) return
    return {
      start: offset - prefix.length,
      items: metadata.fields
        .filter((key) => !metadata.present.has(key))
        .map((key) => ({
          label: key,
          body: key === "banner" ? "banner:\n  src: ${1}\n  alt: ${2}" : `${key}: \${1}`,
        })),
    }
  }

  const literal = article.literal.find((span) => span.start <= offset && offset <= span.end)
  if (literal) {
    const lineStart = offset - prefix.length
    if (!literal.java || literal.start < lineStart) return
    const fence = prefix.slice(literal.start - lineStart)
    if (!/^(?:`{3,}|~{3,})\s*java(?:\s|$)/i.test(fence)) return
    const first = /java$/i.test(fence) && !fence.includes("=")
    const word = first ? "" : /\s([a-z]*)$/i.exec(fence)?.[1]
    if (word === undefined) return
    return {
      start: offset - word.length,
      items: Object.entries(javaFields)
        .filter(([key]) => !fence.includes(` ${key}=`) && !fence.includes(`\t${key}=`))
        .map(([key, value]) => ({
          label: `${key}=`,
          body: `${first ? " " : ""}${key}=\${1:${value}}`,
        })),
    }
  }

  const attr = /^ {0,3}::(litematica|ponder)\{\s*([a-z]*)$/.exec(prefix)
  if (attr) {
    const body = attr[1] === "litematica" ? viewer.litematica : viewer.ponder
    return { start: offset - attr[2].length, items: [{ label: body.split("=")[0], body }] }
  }
  const asset = /^ {0,3}::(litematica\{\s*url|ponder\{\s*src)\s*=\s*(["']?)([^"'}]*)$/.exec(prefix)
  if (asset) {
    return files(
      asset[1].startsWith("litematica") ? "litematica" : "ponder",
      "directive",
      asset[3],
      asset[2],
    )
  }

  const link = /(?<![!\\])(!?)\[[^[\]]*\]\(([^()\s]*)$/.exec(prefix)
  if (link) return files(link[1] ? "image" : "article", "markdown", link[2])
  const wiki = /(?<![!\\])(!?)\[\[([^[\]|]*)(?:\|([^[\]|]*))?$/.exec(prefix)
  if (wiki) {
    if (wiki[1] && wiki[3] !== undefined) return
    return files(wiki[1] ? "image" : "article", "wiki", wiki[3] ?? wiki[2])
  }
  const callout = /^ {0,3}>\s*\[!([a-z]*)$/i.exec(prefix)
  if (callout) {
    return {
      start: offset - callout[1].length,
      items: callouts.map((label) => ({ label, body: next === "]" ? label : `${label}]` })),
    }
  }
  const leaf = /^ {0,3}(::[a-z]*)$/.exec(prefix)
  if (leaf) {
    return {
      start: offset - leaf[1].length,
      items: Object.entries(viewer).map(([name, attribute]) => ({
        label: `::${name}`,
        body: `::${name}{${attribute}}`,
      })),
    }
  }
  const directive = /(?<![:\\]):[a-z-]*$/.exec(prefix)
  if (!directive) return
  // Enter would accept a suggestion after an ordinary colon, as in "Steps:".
  if (trigger === ":" && /\S:$/.test(prefix)) return
  const items = /^ {0,3}#{1,6}\s/.test(prefix)
    ? [{ label: ":advanced", body: ":advanced" }, ...inline]
    : inline
  return { start: offset - directive[0].length, items }
}

/** Viewers resolve assets from the Articles root. Markdown, wiki and translation links are file-relative. */
export function insertPath(request: FileRequest, from: string, target: string): string | undefined {
  if (target === from) return
  const { kind, syntax, quote, lead } = request
  if (kind === "source") {
    const sourceChapter = isReadmeLocaleFile(target.slice(target.lastIndexOf("/") + 1))
    const currentChapter = isReadmeLocaleFile(from.slice(from.lastIndexOf("/") + 1))
    if (target.endsWith(".en.md") || sourceChapter !== currentChapter) return
  }
  let path = target
  if (request.rooted && kind !== "source") {
    path = `/${target}`
  } else if (syntax !== "directive") {
    const origin = from.split("/")
    const destination = target.split("/")
    let shared = 0
    while (shared < origin.length - 1 && origin[shared] === destination[shared]) shared++
    const parents = origin.length - shared - 1
    path = (parents ? "../".repeat(parents) : "./") + destination.slice(shared).join("/")
  }
  if (syntax === "wiki") return /[\]|]/.test(path) ? undefined : path
  if (syntax === "yaml") {
    if (quote === "'") return lead + path.replaceAll("'", "''")
    if (quote === '"') return lead + JSON.stringify(path).slice(1, -1)
    return lead + (/[:#\n]/.test(path) ? JSON.stringify(path) : path)
  }
  // Keep non-ASCII names legible, but don't let a filename end a link or start a fragment.
  const encoded = path.replaceAll(/[\s%?#()"'<>\\&]/gu, (char) =>
    /[()']/.test(char) ? `%${char.charCodeAt(0).toString(16)}` : encodeURIComponent(char),
  )
  return syntax === "directive" && !quote ? `"${encoded}"` : encoded
}

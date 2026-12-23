import { isReservedArticlePath } from "@gtmc/preprocess/articles/source-files"
import { ANSI_COLOR_NAMES } from "@gtmc/preprocess/markdown/ansi-colors"
import {
  CodeProvenanceSyntaxError,
  parseJavaCodeProvenance,
} from "@gtmc/preprocess/markdown/code-provenance"
import { buildRemarkPlugins } from "@gtmc/preprocess/markdown/pipeline/core"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { visit } from "unist-util-visit"
import * as vscode from "vscode"

import { type Issue, type Metadata, readMetadata } from "./metadata"

const parser = unified().use(remarkParse).use(buildRemarkPlugins())
const inline = new Set<string>(["hidden", ...ANSI_COLOR_NAMES])

interface Region {
  start: number
  end: number
  java: boolean
}

export interface Article {
  metadata: Metadata | undefined
  literal: Region[]
  issues: Issue[]
}

function validAsset(value: string, directive: "litematica" | "ponder"): boolean {
  let path = value.trim()
  try {
    path = decodeURIComponent(path)
  } catch {
    // A literal percent sign is legal in an Articles repository filename.
  }
  path = path.replaceAll("\\", "/")
  if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(path) || path.split("/").includes("..")) return false
  return directive === "litematica"
    ? path.endsWith(".litematic")
    : /\.ponder\.(?:ts|js)$/.test(path)
}

/** Parse, but do not run transforms: we need the original directive nodes and source offsets. */
export function analyzeArticle(
  path: string,
  text: string,
  inArticles = false,
): Article | undefined {
  const metadata = readMetadata(path, text, inArticles)
  if (metadata?.skipped || (!metadata && !/::(?:litematica|ponder)\b/.test(text))) return undefined
  // The site never publishes reserved paths, so an unfinished draft may lack its metadata.
  const issues = metadata && !isReservedArticlePath(path) ? metadata.issues : []
  const literal: Region[] = []
  const base = metadata?.bodyStart ?? 0
  const tree = parser.parse(text.slice(base))
  visit(tree, (node, _index, parent) => {
    if (node.position?.start.offset === undefined || node.position.end.offset === undefined) return
    const start = node.position.start.offset + base
    const end = node.position.end.offset + base
    if (
      node.type === "code" ||
      node.type === "inlineCode" ||
      node.type === "math" ||
      node.type === "inlineMath" ||
      node.type === "html"
    ) {
      const java = node.type === "code" && node.lang?.toLowerCase() === "java"
      literal.push({ start, end, java })
      if (metadata && java && node.meta) {
        try {
          parseJavaCodeProvenance(node.meta)
        } catch (error) {
          if (!(error instanceof CodeProvenanceSyntaxError)) throw error
          const newline = text.indexOf("\n", start)
          const lineEnd = newline < 0 ? end : newline
          issues.push({
            start,
            end: text[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd,
            code: error.code,
            message: vscode.l10n.t("Invalid Java code provenance: {0}", error.message),
          })
        }
      }
      return
    }

    function warn(message: string) {
      issues.push({ start, end, code: "directive", message })
    }
    // An unclosed attribute list is just text to remark, not a leaf directive.
    if (
      node.type === "text" &&
      end - start >= 8 &&
      /^::(?:litematica|ponder)\b/.test(text.slice(start, start + 13))
    ) {
      warn(
        vscode.l10n.t(
          "Use {0} or {1} on its own line.",
          '::litematica{url="path.litematic"}',
          '::ponder{src="scene.ponder.ts"}',
        ),
      )
      return
    }
    if (
      node.type !== "leafDirective" &&
      node.type !== "textDirective" &&
      node.type !== "containerDirective"
    ) {
      return
    }
    const { name } = node
    if (name === "litematica" || name === "ponder") {
      const attribute = name === "litematica" ? "url" : "src"
      const target = node.attributes?.[attribute]
      if (node.type !== "leafDirective" || !target?.trim()) {
        warn(vscode.l10n.t("Use {0} on its own line.", `::${name}{${attribute}="…"}`))
      } else if (!validAsset(target, name)) {
        warn(
          name === "litematica"
            ? vscode.l10n.t(
                "'url' must be a .litematic path from the Articles repository root, without '..' or a URL scheme.",
              )
            : vscode.l10n.t(
                "'src' must be a .ponder.ts or .ponder.js path from the Articles repository root, without '..' or a URL scheme.",
              ),
        )
      }
    } else if (metadata && name === "advanced") {
      if (node.type !== "textDirective" || parent?.type !== "heading" || node.children.length) {
        warn(vscode.l10n.t("Use :advanced without arguments in a heading."))
      }
    } else if (metadata && inline.has(name)) {
      if (node.type !== "textDirective" || !node.children.length) {
        warn(vscode.l10n.t("Use :{0}[text] inline.", name))
      }
    } else if (
      metadata &&
      (node.type !== "textDirective" ||
        node.children.length ||
        (node.attributes && Object.keys(node.attributes).length))
    ) {
      // Ignore bare :words in ordinary prose, times, emoji shortcodes and URLs.
      warn(vscode.l10n.t("Unknown GTMC directive '{0}'.", name))
    }
  })
  return { metadata, literal, issues }
}

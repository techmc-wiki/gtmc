import { ANSI_COLOR_NAMES, createAnsiColorTagName } from "@gtmc/preprocess/markdown/ansi-colors"
import { getHastText } from "@gtmc/preprocess/markdown/syntax/hast-text"
import { MERMAID_DIAGRAM_TAG } from "@gtmc/preprocess/markdown/syntax/rehype-mermaid"
import type { Root } from "hast"
import { defaultSchema, type Options } from "rehype-sanitize"
import { visit } from "unist-util-visit"

const idPrefix = "gtmc-content-"

export const articleSchema: Options = {
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    ...ANSI_COLOR_NAMES.map(createAnsiColorTagName),
    "aside",
    "figure",
    "figcaption",
    "mark",
    "hidden",
    "wtucolor",
    "ttcolor",
    "ctcolor",
    "becolor",
    "eucolor",
    "tecolor",
    "atcolor",
    "people-mention",
    MERMAID_DIAGRAM_TAG,
    "litematicaviewer",
    "ponderviewer",
  ],
  strip: ["script", "style", "iframe", "object", "template", "noscript", "svg", "math", "form"],
  clobberPrefix: idPrefix,
  attributes: {
    "*": ["id", "title", ["dataAdvanced", "true"]],
    a: ["href", "ariaDescribedBy", "ariaLabel", "dataFootnoteRef", "dataFootnoteBackref"],
    aside: [["dataCallout", "warning", "tip", "important", "crash", "corruption"]],
    code: [["className", /^language-[\w+.#-]+$/, "math-inline", "math-display"]],
    div: [["data-advanced-section", "true"]],
    img: ["src", "alt"],
    input: ["checked"],
    ol: ["start"],
    pre: ["data-code-label"],
    section: ["dataFootnotes"],
    td: ["colSpan", "rowSpan", ["align", "left", "center", "right"]],
    th: ["colSpan", "rowSpan", ["align", "left", "center", "right"]],
    "people-mention": ["dataPersonKey"],
    [MERMAID_DIAGRAM_TAG]: ["data-mermaid-diagram"],
    litematicaviewer: ["url"],
    ponderviewer: ["src"],
  },
  protocols: { href: ["http", "https"], src: [], url: [] },
  required: {
    input: { disabled: true, type: "checkbox" },
    hidden: { tabIndex: 0 },
  },
}

// Check decoded paths as well as the scheme check on the original attribute.
// The host resolves images relative to the document and enforces the workspace boundary.
function relativePath(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return
  let decoded: string
  try {
    decoded = decodeURIComponent(value)
  } catch {
    return
  }
  if (
    decoded.trim() !== decoded ||
    decoded.startsWith("/") ||
    /[\\\p{Cc}]|%[\da-f]{2}|^[^/?#]*:/iu.test(decoded)
  ) {
    return
  }
  return decoded
}

function safeHref(value: unknown): string | undefined {
  if (typeof value !== "string") return
  if (value.startsWith("#")) return `#${idPrefix}${value.slice(1)}`
  if (!/^https?:\/\//i.test(value)) return relativePath(value) ? value : undefined
  if (/[\\\s\p{Cc}]/u.test(value)) return
  try {
    const url = new URL(value)
    if (!url.username && !url.password) return url.href
  } catch {
    return
  }
}

export function rehypeReferences() {
  return (tree: Root) => {
    visit(tree, "element", (node) => {
      const props = node.properties
      switch (node.tagName) {
        case "a":
          props.href = safeHref(props.href)
          break
        case "img": {
          const path = relativePath(props.src)?.split(/[?#]/, 1)[0]
          if (path && /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(path)) break
          node.tagName = "span"
          node.properties = {}
          node.children = [{ type: "text", value: typeof props.alt === "string" ? props.alt : "" }]
          break
        }
        case "litematicaviewer": {
          const path = relativePath(props.url)
          if (!path || path.split("/").includes("..") || !/\.(?:litematic|zip)$/i.test(path)) {
            node.tagName = "code"
            node.properties = {}
            node.children = [{ type: "text", value: "::litematica" }]
          } else {
            node.children = [{ type: "text", value: path }]
          }
          break
        }
        case "ponderviewer": {
          // Ponder scene modules are workspace code, never import or execute them in a preview.
          const path = relativePath(props.src)
          node.tagName = "code"
          node.properties = {}
          node.children = [{ type: "text", value: path ? `::ponder{src="${path}"}` : "::ponder" }]
          break
        }
        case MERMAID_DIAGRAM_TAG:
          node.children = [{ type: "text", value: getHastText(node) }]
          break
      }
    })
  }
}

import type { Root } from "mdast"
import remarkDirective from "remark-directive"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { visit } from "unist-util-visit"

/**
 * Collect `::litematica{url=...}` references from Markdown.
 *
 * Parsing (rather than scanning text) keeps directives inside fenced code
 * blocks out of the result, so samples in articles do not become assets the
 * build must mirror.
 */
export function collectLitematicaReferences(markdown: string): string[] {
  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .parse(markdown) as Root
  const references: string[] = []

  visit(tree, (node) => {
    if (node.type !== "textDirective" && node.type !== "leafDirective") return
    if (node.name !== "litematica") return

    const url = node.attributes?.url
    if (typeof url === "string" && url.trim().length > 0) {
      references.push(url.trim())
    }
  })

  return references
}

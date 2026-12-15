import type { Root } from "mdast"
import remarkDirective from "remark-directive"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { visit } from "unist-util-visit"

/**
 * Collect `::<directive>{<attribute>=...}` references from Markdown.
 *
 * Parsing (rather than scanning text) keeps directives inside fenced code
 * blocks out of the result, so samples in articles do not become assets the
 * build must mirror.
 */
export function collectDirectiveAttribute(
  markdown: string,
  directive: string,
  attribute: string,
): string[] {
  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .parse(markdown) as Root
  const references: string[] = []

  visit(tree, (node) => {
    if (node.type !== "textDirective" && node.type !== "leafDirective") return
    if (node.name !== directive) return

    const value = node.attributes?.[attribute]
    if (typeof value === "string" && value.trim().length > 0) {
      references.push(value.trim())
    }
  })

  return references
}

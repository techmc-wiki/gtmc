import type { ElementContent, Root, RootContent } from "hast"
import rehypeRaw from "rehype-raw"
import rehypeSlug from "rehype-slug"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"

import { buildRemarkPlugins } from "./pipeline/core"
import { rehypeAdvancedSections } from "./syntax/rehype-advanced-sections"
import { rehypeCJKSpacingBrowser } from "./transforms/rehype-cjk-spacing.browser"

export interface ArticleOutlineEntry {
  id: string
  label: string
  level: number
  advanced: boolean
}

const HEADING_TAG = /^h([1-4])$/
const SKIPPED_TAG: Record<string, true> = { script: true, style: true }

function collectText(node: ElementContent): string {
  if (node.type === "text") return node.value
  if (node.type !== "element") return ""

  if (SKIPPED_TAG[node.tagName]) return ""
  if (node.properties.ariaHidden === "true") return ""
  if (node.properties.hidden === true) return ""

  return node.children.map(collectText).join("")
}

function collectHeadings(
  nodes: RootContent[],
  advanced: boolean,
  entries: ArticleOutlineEntry[],
  seen: Set<string>,
): void {
  for (const node of nodes) {
    if (node.type !== "element") continue

    const insideAdvanced = advanced || node.properties["data-advanced-section"] === "true"
    const match = HEADING_TAG.exec(node.tagName)

    if (match) {
      const id = typeof node.properties.id === "string" ? node.properties.id : ""
      const label = collectText(node).replaceAll(/\s+/g, " ").trim()
      if (id && label && !seen.has(id)) {
        seen.add(id)
        entries.push({
          id,
          label,
          level: Number(match[1]),
          advanced: insideAdvanced || node.properties["data-advanced"] === "true",
        })
      }
    }

    if (node.children.length > 0) {
      collectHeadings(node.children, insideAdvanced, entries, seen)
    }
  }
}

/**
 * Headings of a rendered article as the reader outline shows them. Runs the
 * same remark transforms and slug/advanced-section rehype steps as the site
 * renderer, so ids and labels match the headings in the page without reading
 * them back out of the DOM.
 */
export async function articleOutlineFromMarkdown(content: string): Promise<ArticleOutlineEntry[]> {
  const processor = unified()
    .use(remarkParse)
    .use(buildRemarkPlugins())
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSlug)
    .use(rehypeAdvancedSections)
    .use(rehypeCJKSpacingBrowser)

  const tree = (await processor.run(processor.parse(content), content)) as Root
  const entries: ArticleOutlineEntry[] = []
  collectHeadings(tree.children, false, entries, new Set())
  return entries
}

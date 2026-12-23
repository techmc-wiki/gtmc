import { load } from "js-yaml/browser"
import type { Root } from "mdast"

export function splitFrontmatter(markdown: string): { body: string; metadata?: unknown } {
  const source = markdown.startsWith("\uFEFF") ? markdown.slice(1) : markdown
  const open = /^---[ \t]*\r?\n/.exec(source)
  if (!open) return { body: source }
  const rest = source.slice(open[0].length)
  const close = /^---[ \t]*(?:\r?\n|$)/m.exec(rest)
  if (!close) return { body: source }

  const body = rest.slice(close.index + close[0].length)
  try {
    const metadata = load(rest.slice(0, close.index), { maxAliases: 0, maxDepth: 16 })
    return { body, metadata }
  } catch {
    // An unfinished YAML value should not mask the rest of a live preview.
    return { body }
  }
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function applyFrontmatter(tree: Root, metadata: unknown): void {
  if (!isMapping(metadata)) return
  const title = metadata.title ?? metadata["intro-title"] ?? metadata["chapter-title"]
  if (typeof title === "string" && title.trim()) {
    const first = tree.children[0]
    const replace = first?.type === "heading" && first.depth === 1
    tree.children.splice(0, replace ? 1 : 0, {
      type: "heading",
      depth: 1,
      children: [{ type: "text", value: title.trim() }],
    })
  }
  const { banner } = metadata
  if (isMapping(banner) && typeof banner.src === "string" && banner.src) {
    tree.children.unshift({
      type: "paragraph",
      children: [
        { type: "image", url: banner.src, alt: typeof banner.alt === "string" ? banner.alt : "" },
      ],
    })
  }
}

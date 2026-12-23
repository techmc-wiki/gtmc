import {
  getArticleHighlighter,
  highlightArticleCode,
} from "@gtmc/preprocess/markdown/syntax/article-highlighter"
import { getHastText } from "@gtmc/preprocess/markdown/syntax/hast-text"
import type { Element, Root } from "hast"
import { visit } from "unist-util-visit"

export function rehypeHighlight() {
  return async (tree: Root) => {
    const blocks: { code: Element; language: string }[] = []
    visit(tree, "element", (code, _, parent) => {
      if (code.tagName !== "code" || parent?.type !== "element" || parent.tagName !== "pre") return
      const classes = code.properties.className
      if (!Array.isArray(classes)) return
      const name = classes.find((item) => typeof item === "string" && item.startsWith("language-"))
      if (typeof name !== "string" || name === "language-math") return
      blocks.push({ code, language: name.slice("language-".length) })
    })
    if (!blocks.length) return

    const highlighter = await getArticleHighlighter()
    const languages = highlighter.getLoadedLanguages()
    for (const { code, language } of blocks) {
      if (!languages.includes(language)) continue
      const source = getHastText(code)
      // Keep large dumps readable without tokenizing them on each keystroke.
      if (source.length > 64 * 1024) continue
      const highlighted = highlightArticleCode(highlighter, source, language)
      if (highlighted) code.children = highlighted.children
    }
  }
}

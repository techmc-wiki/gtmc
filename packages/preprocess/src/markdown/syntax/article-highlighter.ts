import type { Element } from "hast"
import { createHighlighterCore, type HighlighterCore } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"
import java from "shiki/langs/java.mjs"
import log from "shiki/langs/log.mjs"
import markdown from "shiki/langs/markdown.mjs"
import perl from "shiki/langs/perl.mjs"
import yaml from "shiki/langs/yaml.mjs"
import minDark from "shiki/themes/min-dark.mjs"
import solarizedLight from "shiki/themes/solarized-light.mjs"

let highlighterPromise: Promise<HighlighterCore> | undefined

// Keep the persisted cache and its Node imports out of browser consumers.
export function getArticleHighlighter(): Promise<HighlighterCore> {
  highlighterPromise ??= createHighlighterCore({
    themes: [solarizedLight, minDark],
    langs: [java, yaml, markdown, log, perl],
    engine: createJavaScriptRegexEngine(),
  })
  return highlighterPromise
}

export function highlightArticleCode(highlighter: HighlighterCore, rawCode: string, lang: string) {
  const highlighted = highlighter.codeToHast(rawCode, {
    lang,
    themes: { light: "solarized-light", dark: "min-dark" },
    defaultColor: "light",
  })
  const pre = highlighted.children.find(
    (child): child is Element => child.type === "element" && child.tagName === "pre",
  )
  return pre?.children.find(
    (child): child is Element => child.type === "element" && child.tagName === "code",
  )
}

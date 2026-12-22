import type { CodeReference } from "@gtmc/preprocess/markdown/code-provenance"
import { buildRehypePlugins, buildRemarkPlugins } from "@gtmc/preprocess/markdown/pipeline/core"
import type { RehypeShikiPlugin } from "@gtmc/preprocess/markdown/syntax/rehype-shiki"
import { rehypeCJKSpacingBrowser } from "@gtmc/preprocess/markdown/transforms/rehype-cjk-spacing.browser"
import type { ReactNode } from "react"
import ReactMarkdown from "react-markdown"

import { createArticleLinkResolver } from "@/lib/markdown/article-links"
import type { MicrotimingIndex } from "@/lib/microtiming/microtiming-index"

import { createAComponent } from "./a-component"
import { getMarkdownComponents } from "./get-markdown-components"

interface MarkdownRendererProps {
  content: string
  locale?: string
  rawPath?: string
  resolveHref?: (href: string) => string
  assetUrls?: Record<string, string>
  shikiPlugin?: RehypeShikiPlugin
  codeReferences?: readonly CodeReference[]
  headingAction?: ReactNode
  microtimingIndex?: MicrotimingIndex
}

export function MarkdownRenderer({
  content,
  locale,
  rawPath = "",
  resolveHref = createArticleLinkResolver(rawPath),
  assetUrls,
  shikiPlugin,
  codeReferences,
  headingAction,
  microtimingIndex,
}: MarkdownRendererProps) {
  const remarkPlugins = buildRemarkPlugins()
  const rehypePlugins = buildRehypePlugins({
    shikiPlugin,
    codeReferences,
    cjkSpacingPlugin: rehypeCJKSpacingBrowser,
  })

  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={getMarkdownComponents(
        rawPath,
        content,
        createAComponent(resolveHref, locale),
        headingAction,
        assetUrls,
        microtimingIndex,
      )}>
      {content}
    </ReactMarkdown>
  )
}

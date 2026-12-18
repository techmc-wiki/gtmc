import dynamic from "next/dynamic"
import type { ComponentType } from "react"

// oxlint-disable-next-line import/no-unassigned-import
import "@gtmc/preprocess/katex.css"

interface LazyMarkdownPreviewProps {
  content: string
  rawPath?: string
}

export const LazyMarkdownPreview: ComponentType<LazyMarkdownPreviewProps> = dynamic(
  () => import("@/components/markdown/markdown-renderer").then((mod) => mod.MarkdownRenderer),
  {
    ssr: false,
    loading: () => <p className="editor-panel">LOADING_PREVIEW_</p>,
  },
)

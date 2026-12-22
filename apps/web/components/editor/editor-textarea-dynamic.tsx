import dynamic from "next/dynamic"
import type { ComponentType } from "react"

import type { EditorTextareaProps } from "@/components/editor/editor-textarea"

export const EditorTextareaDynamic: ComponentType<EditorTextareaProps> = dynamic(
  () => import("@/components/editor/editor-textarea").then((mod) => mod.EditorTextarea),
  {
    ssr: false,
    loading: () => <div className="bg-muted h-64 w-full animate-pulse rounded-none" />,
  },
)

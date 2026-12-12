import dynamic from "next/dynamic"
import type { ComponentProps, ComponentType } from "react"

import type { EditorTextarea } from "@/components/editor/editor-textarea"

type EditorProps = ComponentProps<typeof EditorTextarea>

export const EditorTextareaDynamic: ComponentType<EditorProps> = dynamic<EditorProps>(
  () => import("@/components/editor/editor-textarea").then((mod) => mod.EditorTextarea),
  {
    ssr: false,
    loading: () => <div className="bg-muted h-64 w-full animate-pulse rounded-none" />,
  },
)

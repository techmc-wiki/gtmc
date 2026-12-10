"use client"

import dynamic from "next/dynamic"
import type { JSX } from "react"

import type { MicrotimingPonderViewerProps } from "@/components/articles/microtiming-ponder-viewer"
import { cn } from "@/lib/cn"

const loadMicrotimingPonderViewer = () => import("@/components/articles/microtiming-ponder-viewer")

/** The frame the viewer replaces once its chunk lands: a figure inline, the workspace on a page. */
function ViewerPlaceholder({ expanded = false }: { expanded?: boolean }): JSX.Element {
  return (
    <div
      className={cn(
        "border-tech-line bg-surface-overlay/70 text-tech-main/70 flex items-center justify-center rounded-sm border text-sm tracking-[0.18em] uppercase",
        expanded ? "h-full w-full" : "aspect-video w-full",
      )}>
      LOADING_PONDER_
    </div>
  )
}

const MicrotimingPonderViewerInline = dynamic(loadMicrotimingPonderViewer, {
  ssr: false,
  loading: () => <ViewerPlaceholder />,
})

const MicrotimingPonderViewerExpanded = dynamic(loadMicrotimingPonderViewer, {
  ssr: false,
  loading: () => <ViewerPlaceholder expanded />,
})

export function MicrotimingPonderViewerDynamic({
  expanded = false,
  ...props
}: MicrotimingPonderViewerProps): JSX.Element {
  const Viewer = expanded ? MicrotimingPonderViewerExpanded : MicrotimingPonderViewerInline
  return <Viewer key={`${props.root}/${props.manifest}`} expanded={expanded} {...props} />
}

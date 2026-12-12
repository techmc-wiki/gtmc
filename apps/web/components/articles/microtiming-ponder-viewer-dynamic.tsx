"use client"

import { loadManifest } from "@gtmc/microtiming/ponder"
import type { Manifest } from "@gtmc/microtiming/wire"
import dynamic from "next/dynamic"
import { type JSX, useEffect, useState } from "react"

import type { MicrotimingPonderViewerProps } from "@/components/articles/microtiming-ponder-viewer"
import { cn } from "@/lib/cn"

const loadMicrotimingPonderViewer = () => import("@/components/articles/microtiming-ponder-viewer")
const loadMicrotimingLiveViewer = () => import("@/components/articles/microtiming-live-viewer")

/** The frame the viewer replaces once its chunk lands: a figure inline, the workspace on a page. */
function ViewerPlaceholder({ expanded = false }: { expanded?: boolean }): JSX.Element {
  return (
    <div
      className={cn(
        "border-tech-line bg-surface-overlay/70 text-tech-main/70 flex items-center justify-center rounded-none border text-sm tracking-[0.18em] uppercase",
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

const MicrotimingLiveViewerInline = dynamic(loadMicrotimingLiveViewer, {
  ssr: false,
  loading: () => <ViewerPlaceholder />,
})

const MicrotimingLiveViewerExpanded = dynamic(loadMicrotimingLiveViewer, {
  ssr: false,
  loading: () => <ViewerPlaceholder expanded />,
})

function PublicationViewer({
  root,
  manifest: sha,
  expanded,
  ...props
}: MicrotimingPonderViewerProps) {
  const [result, setResult] = useState<{ manifest: Manifest } | { error: string } | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadManifest(root, sha).then(
      (manifest) => {
        if (!cancelled) setResult({ manifest })
      },
      (error: Error) => {
        if (!cancelled) setResult({ error: error.message })
      },
    )
    return () => {
      cancelled = true
    }
  }, [root, sha])
  if (!result) return <ViewerPlaceholder expanded={expanded} />
  if ("error" in result) {
    return (
      <p className="border-tech-line text-tech-main/70 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
        {result.error}
      </p>
    )
  }
  const { manifest } = result
  if ("mode" in manifest) {
    const Viewer = expanded ? MicrotimingLiveViewerExpanded : MicrotimingLiveViewerInline
    return <Viewer root={root} manifest={manifest} expanded={expanded} {...props} />
  }
  const Viewer = expanded ? MicrotimingPonderViewerExpanded : MicrotimingPonderViewerInline
  return <Viewer root={root} manifest={manifest} expanded={expanded} {...props} />
}

export function MicrotimingPonderViewerDynamic(props: MicrotimingPonderViewerProps): JSX.Element {
  return <PublicationViewer key={`${props.root}/${props.manifest}`} {...props} />
}

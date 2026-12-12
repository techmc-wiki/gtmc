"use client"

import dynamic from "next/dynamic"

import type { PonderViewerProps } from "@/components/articles/ponder-viewer"

const PonderViewer = dynamic(() => import("@/components/articles/ponder-viewer"), {
  ssr: false,
  loading: () => <PonderViewerFallback />,
})

function PonderViewerFallback() {
  return (
    <div className="border-tech-line bg-surface-overlay/70 text-tech-main/70 flex aspect-video items-center justify-center rounded-none border text-sm tracking-[0.18em] uppercase">
      LOADING_PONDER_
    </div>
  )
}

export function PonderViewerDynamic(props: PonderViewerProps) {
  // Keyed by source so switching articles starts a fresh player instead of resetting state in place.
  return <PonderViewer key={props.source.key} {...props} />
}

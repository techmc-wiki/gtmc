"use client"

import dynamic from "next/dynamic"

import type { LitematicaViewerProps } from "@/components/articles/litematica-viewer"

const litematicaFallbackStyle = { height: 400 }

const LitematicaViewer = dynamic(() => import("@/components/articles/litematica-viewer"), {
  loading: () => <LitematicaViewerFallback />,
})

function LitematicaViewerFallback() {
  return (
    <div
      className="border-tech-line bg-surface-overlay/70 text-muted-foreground flex items-center justify-center rounded-none border text-sm tracking-[0.18em] uppercase"
      style={litematicaFallbackStyle}>
      LOADING_SCHEMATIC_
    </div>
  )
}

export function LitematicaViewerDynamic(props: LitematicaViewerProps) {
  // Keyed by url so switching articles starts a fresh viewer instead of resetting state in place.
  return <LitematicaViewer key={props.url} {...props} />
}

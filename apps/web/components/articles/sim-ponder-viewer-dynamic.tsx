"use client"

import dynamic from "next/dynamic"
import type { JSX } from "react"

import type { SimPonderViewerProps } from "@/components/articles/sim-ponder-viewer"

const SimPonderViewer = dynamic(() => import("@/components/articles/sim-ponder-viewer"), {
  ssr: false,
  loading: () => (
    <div className="border-tech-line bg-surface-overlay/70 text-tech-main/70 flex aspect-video items-center justify-center rounded-sm border text-sm tracking-[0.18em] uppercase">
      LOADING_PONDER_
    </div>
  ),
})

export function SimPonderViewerDynamic(props: SimPonderViewerProps): JSX.Element {
  return <SimPonderViewer key={`${props.root}/${props.manifest}`} {...props} />
}

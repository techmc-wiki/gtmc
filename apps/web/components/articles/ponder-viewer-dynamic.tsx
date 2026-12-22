"use client"

import { useTranslations } from "next-intl"
import dynamic from "next/dynamic"

import type { PonderViewerProps } from "@/components/articles/ponder-viewer"

const PonderViewer = dynamic(() => import("@/components/articles/ponder-viewer"), {
  ssr: false,
  loading: () => <PonderViewerFallback />,
})

function PonderViewerFallback() {
  const t = useTranslations("PonderViewer")
  return (
    <output className="type-ui border-border bg-overlay text-muted-foreground flex aspect-video items-center justify-center border">
      {t("loading")}
    </output>
  )
}

export function PonderViewerDynamic(props: PonderViewerProps) {
  // Keyed by source so switching articles starts a fresh player instead of resetting state in place.
  return <PonderViewer key={props.source.key} {...props} />
}

"use client"

import { useTranslations } from "next-intl"
import dynamic from "next/dynamic"
import { Suspense } from "react"

import type { LitematicaViewerProps } from "@/components/articles/litematica-viewer"

const LitematicaViewer = dynamic(() => import("@/components/articles/litematica-viewer"))

function LitematicaViewerFallback({ height = 400 }: Pick<LitematicaViewerProps, "height">) {
  const t = useTranslations("LitematicaViewer")
  return (
    <figure className="border-border bg-overlay my-8 w-full border">
      <output
        style={{ height }}
        className="type-ui bg-background text-muted-foreground flex items-center justify-center p-4">
        {t("loading")}
      </output>
      <div aria-hidden className="border-border box-content h-11 border-t py-2" />
    </figure>
  )
}

export function LitematicaViewerDynamic(props: LitematicaViewerProps) {
  // Keyed by url so switching articles starts a fresh viewer instead of resetting state in place.
  return (
    <Suspense key={props.url} fallback={<LitematicaViewerFallback height={props.height} />}>
      <LitematicaViewer {...props} />
    </Suspense>
  )
}

"use client"

import { localSource } from "@gtmc/microtiming/ponder"
import type { Simulated } from "@gtmc/microtiming/runtime"
import { ScrollArea, ScrollAreaViewport } from "@ui-sdk/react/scroll-area"
import { useTranslations } from "next-intl"
import dynamic from "next/dynamic"
import { useMemo } from "react"

const SimulationSession = dynamic(
  () => import("@/components/articles/microtiming-ponder-viewer").then((m) => m.SimulationSession),
  { ssr: false },
)

export function PlaygroundResult({ name, output }: { name: string; output: Simulated }) {
  const t = useTranslations("MicrotimingPlayground")
  const source = useMemo(() => localSource(name, output.graph), [name, output.graph])

  return (
    <div className="min-w-0 space-y-6">
      <div className="overflow-x-auto">
        <div className="h-[clamp(28rem,72dvh,56rem)] min-w-[40rem]">
          <SimulationSession key={name} graph={source} expanded />
        </div>
      </div>
      <section className="space-y-3">
        <h2 className="type-title">{t("summary")}</h2>
        <ScrollArea>
          <ScrollAreaViewport
            tabIndex={0}
            aria-label={t("summary")}
            className="focus-ring bg-card max-h-80 overflow-auto border p-4">
            <pre className="mono-label">{output.summary}</pre>
          </ScrollAreaViewport>
        </ScrollArea>
      </section>
    </div>
  )
}

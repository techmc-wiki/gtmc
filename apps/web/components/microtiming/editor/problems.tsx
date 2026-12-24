"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"

import { PlaygroundReport } from "@/components/microtiming/playground-report"
import { Button } from "@/components/ui/shadcn/button"
import type { Panel } from "@/lib/microtiming/editor-config"
import type { PlacedProblem, Reason } from "@/lib/microtiming/editor-page"

export function useReasonText() {
  const t = useTranslations("MicrotimingPlayground.editor.reasons")
  return ({ key, message }: Reason) => t(t.has(key) ? key : "other", { message })
}

/** The one place for what is wrong with the file, the detection and the last run. */
export function Problems({
  problems,
  onGoTo,
  onSelectBlock,
}: {
  problems: readonly PlacedProblem[]
  onGoTo: (panel: Panel) => void
  onSelectBlock: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const reasonText = useReasonText()
  return problems.map((placed) => {
    if (placed.kind === "report") {
      const { problem } = placed
      const unsupported = typeof problem !== "string" && problem.code === "E_UNSUPPORTED_MECHANISM"
      return (
        <div key={JSON.stringify(problem)} className="space-y-2">
          <PlaygroundReport problem={problem} onSelectBlock={onSelectBlock} />
          {unsupported ? (
            <div className="type-ui flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1">{t("page.leaveOut")}</p>
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={() => onGoTo("range")}>
                {t("page.goTo", { panel: t("range.title") })}
              </Button>
            </div>
          ) : null}
        </div>
      )
    }
    const { pointer, reason } = placed
    return (
      <div
        key={pointer + reason.message}
        className="border-destructive/40 bg-destructive/10 type-ui flex flex-wrap items-center gap-3 border p-4">
        <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
          <p role="alert" className="text-destructive">
            {placed.kind === "field" ? `${t(`${placed.panel}.title`)}${t("colon")}` : null}
            {reasonText(reason)}
          </p>
          <p>
            <code className="mono-label">{pointer}</code>
          </p>
          {placed.kind === "file" ? <p>{t("page.correctFile")}</p> : null}
        </div>
        {placed.kind === "field" ? (
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={() => onGoTo(placed.panel)}>
            {t("page.goTo", { panel: t(`${placed.panel}.title`) })}
          </Button>
        ) : null}
      </div>
    )
  })
}

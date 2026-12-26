"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { LoaderCircle, ScanSearch } from "lucide-react"
import { useTranslations } from "next-intl"

import { HINT_CLASS } from "@/components/microtiming/editor/fields"
import { Button } from "@/components/ui/shadcn/button"
import { clickableType } from "@/lib/microtiming/editor-config"
import { MAX_DETECTED_ACTIONS, type PlaygroundDocument } from "@/lib/microtiming/playground"

export interface DetectionProps {
  discovery: PlaygroundDocument["discovery"]
  /** Declares the clickable blocks in the range that are not declared yet. */
  onDiscover: () => void
  /** Selects a block in the picture. */
  onSelect: (at: Pos) => void
}

/** Finds clickable blocks and says what came of it. */
export function Detection({
  discovery,
  onDiscover,
  onSelect,
  disabled = false,
  showResult = true,
}: DetectionProps & {
  disabled?: boolean
  /** Off while the last result is about something else. */
  showResult?: boolean
}) {
  const t = useTranslations("MicrotimingPlayground.editor.detection")
  const reasons = useTranslations("MicrotimingPlayground.editor.reasons")
  const pending = discovery.status === "pending"
  return (
    <div className="space-y-3">
      <Button
        variant="outline"
        className="min-h-11"
        disabled={disabled || pending}
        onClick={onDiscover}>
        {pending ? (
          <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
        ) : (
          <ScanSearch aria-hidden />
        )}
        {pending ? t("pending") : t("detect")}
      </Button>
      {showResult ? (
        <>
          <output className="type-ui block empty:hidden">
            {discovery.status === "done" ? t("added", { count: discovery.added }) : null}
            {discovery.status === "refused"
              ? t("refused", { count: discovery.found, limit: MAX_DETECTED_ACTIONS })
              : null}
            {discovery.status === "failed" ? t("failed") : null}
          </output>
          {discovery.status === "done" && discovery.skipped.length ? (
            <>
              <p className="type-ui">{t("skipped", { count: discovery.skipped.length })}</p>
              <ul className="divide-border max-h-64 divide-y overflow-y-auto border-y">
                {discovery.skipped.map(({ at, state, reason }) => (
                  <li key={at.join()}>
                    <button
                      type="button"
                      className="focus-ring hover:bg-accent/25 min-h-11 w-full py-2 text-start"
                      onClick={() => onSelect(at)}>
                      <span className="type-ui block">
                        {t("blockAt", {
                          type: clickableType(state) ?? "other",
                          at: at.join(", "),
                        })}
                      </span>
                      <span className={HINT_CLASS}>
                        {reasons(reasons.has(reason) ? reason : "unsuitable")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

"use client"

import { useTranslations } from "next-intl"
import { useMemo } from "react"

import type { HintLabels } from "@/lib/microtiming/hints"

/** Translates a playback key, falling back to the caller's English text. */
export type LiveTranslate = (
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
) => string

/** The viewer's translated labels: panel chrome text and the in-scene hint words. */
export function useLiveLabels(): { label: LiveTranslate; hintLabels: HintLabels } {
  const t = useTranslations("ponderPlayback")
  const label: LiveTranslate = (key, fallback, values) =>
    t.has(key) ? (values ? t(key, values) : t(key)) : fallback
  const hintLabels = useMemo(
    (): HintLabels => ({
      tileTickAdd: t("hints.tileTickAdd"),
      tileTickRun: t("hints.tileTickRun"),
      blockEventAdd: t("hints.blockEventAdd"),
      blockEventRun: t("hints.blockEventRun"),
      ncTarget: t("hints.ncTarget"),
      ppTarget: t("hints.ppTarget"),
      write: t("hints.write"),
    }),
    [t],
  )
  return { label, hintLabels }
}

"use client"

import { useTranslations } from "next-intl"

import { Link } from "@/i18n/navigation"

import type { LiveSession } from "./use-microtiming-live"

interface LiveStatusProps {
  session: LiveSession
  standaloneHref: string | undefined
}

export function LiveStatus({ session, standaloneHref }: LiveStatusProps) {
  const { status, tick, newest, playing, tps, speed } = session
  const running = status.kind === "running"
  const t = useTranslations("ponderPlayback")
  // Caught up with a frozen world: nothing will happen until the reader clicks.
  const waiting = running && session.waiting && tick >= newest
  return (
    <div className="border-tech-line text-tech-main/70 flex flex-wrap items-center gap-2 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
      <span role={status.kind === "failed" ? "alert" : undefined}>
        {status.kind === "failed"
          ? t("live.failure", { tick: status.tick, code: status.code, message: status.message })
          : t(
              status.kind === "opening"
                ? "live.opening"
                : waiting
                  ? "live.waiting"
                  : "live.running",
            )}
      </span>
      {running &&
      !waiting &&
      playing &&
      session.mode === "tick" &&
      tps !== null &&
      tps < 20 * speed ? (
        <span>{t("live.tps", { tps })}</span>
      ) : null}
      {standaloneHref ? (
        <Link href={standaloneHref} className="hover:text-tech-signal ml-auto underline">
          {t("controls.openPage")}
        </Link>
      ) : null}
    </div>
  )
}

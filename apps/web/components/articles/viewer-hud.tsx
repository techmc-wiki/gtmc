"use client"

import { useTranslations } from "next-intl"
import { type ReactNode, useSyncExternalStore } from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { cn } from "@/lib/cn"

export const COARSE_POINTER_QUERY = "(pointer: coarse)"

function subscribeTouchPrimary(onChange: () => void) {
  const query = window.matchMedia(COARSE_POINTER_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

export function useTouchPrimary() {
  return useSyncExternalStore(
    subscribeTouchPrimary,
    () => window.matchMedia(COARSE_POINTER_QUERY).matches,
    () => false,
  )
}

const keycap = (key: ReactNode) => <Kbd>{key}</Kbd>

interface ViewerLegendProps {
  active: boolean
  isTouch: boolean
  notice: boolean
  flight: { locked: boolean; descend: "downC" | "downShift" } | null
  onDone: () => void
  className?: string
}

export function ViewerLegend({
  active,
  isTouch,
  notice,
  flight,
  onDone,
  className,
}: ViewerLegendProps) {
  const t = useTranslations("ViewerHints")
  const emphasis = !active && notice && "text-foreground font-medium"
  return (
    <div
      className={cn(
        "type-ui text-muted-foreground flex min-w-0 items-center gap-x-3 gap-y-1",
        !isTouch && "flex-wrap",
        className,
      )}>
      {isTouch ? (
        active ? (
          <>
            <span className="min-w-0 flex-1">{t("touchActive")}</span>
            <Button
              variant="outline"
              size="sm"
              className="pointer-events-auto min-h-11"
              onClick={onDone}>
              {t("done")}
            </Button>
          </>
        ) : (
          <span className={cn(emphasis)}>{t("touch")}</span>
        )
      ) : flight ? (
        flight.locked ? (
          (["move", "up", flight.descend, "unlock"] as const).map((action) => (
            <span key={action} className="inline-flex items-center gap-1">
              {t.rich(action, { key: keycap })}
            </span>
          ))
        ) : (
          <span>{t("lock")}</span>
        )
      ) : (
        <>
          <span>{t("rotate")}</span>
          <span>{t("pan")}</span>
          <span className={cn(emphasis)}>{t(active ? "zoom" : "wheel")}</span>
        </>
      )}
    </div>
  )
}

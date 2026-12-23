"use client"

import { LoaderCircle, Zap } from "lucide-react"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"
import { toast } from "sonner"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"
import {
  getRedstoneDisplay,
  prefetchRedstoneDisplay,
  setRedstoneDisplay,
  subscribeDownloadProgress,
} from "@/lib/redstone-display/store"
import { useRedstoneDisplayStatus } from "@/lib/redstone-display/use-redstone-display"

const TOAST_ID = "redstone-display"
/** A cached or prefetched pack arrives sooner than this and needs no toast. */
const TOAST_DELAY_MS = 400
const PACK_PAGE = "https://modrinth.com/resourcepack/xk-redstone-display"

/** Switches the redstone display textures on or off in every viewer on the site. */
export function RedstoneDisplayToggle(): ReactNode {
  const t = useTranslations("RedstoneDisplay")
  const status = useRedstoneDisplayStatus()

  const turnOn = async () => {
    let unsubscribe: (() => void) | undefined
    const timer = window.setTimeout(() => {
      unsubscribe = subscribeDownloadProgress((progress) => {
        // Turned off again: the download goes on in case the reader changes their mind.
        if (getRedstoneDisplay().status !== "loading") return
        toast.loading(
          progress === null
            ? t("downloading")
            : t("downloadingPercent", { percent: Math.round(progress * 100) }),
          { id: TOAST_ID },
        )
      })
    }, TOAST_DELAY_MS)
    try {
      await setRedstoneDisplay(true)
      toast.dismiss(TOAST_ID)
    } catch {
      toast.error(t("downloadFailed"), { id: TOAST_ID })
    } finally {
      window.clearTimeout(timer)
      unsubscribe?.()
    }
  }

  return (
    <IconButton
      label={t("toggle")}
      aria-pressed={status !== "off"}
      aria-busy={status === "loading" || undefined}
      onPointerEnter={status === "off" ? prefetchRedstoneDisplay : undefined}
      onFocus={status === "off" ? prefetchRedstoneDisplay : undefined}
      onClick={() => {
        if (status === "off") void turnOn()
        else {
          void setRedstoneDisplay(false)
          toast.dismiss(TOAST_ID)
        }
      }}>
      {status === "loading" ? (
        <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
      ) : (
        <Zap aria-hidden />
      )}
    </IconButton>
  )
}

/** Credits the author in the corner of a viewer that draws with their textures. */
export function RedstoneDisplayCredit({ className }: { className?: string }): ReactNode {
  const t = useTranslations("RedstoneDisplay")
  if (useRedstoneDisplayStatus() !== "on") return null
  return (
    <a
      href={PACK_PAGE}
      target="_blank"
      rel="noopener noreferrer"
      title={t("creditTitle")}
      className={cn(
        "footer-link bg-overlay text-muted-foreground pointer-events-auto px-2 py-1 text-xs",
        className,
      )}>
      {t("credit")}
    </a>
  )
}

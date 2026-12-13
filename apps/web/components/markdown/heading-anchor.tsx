"use client"

import { Check, CircleAlert, Link2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback } from "react"

import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import { cn } from "@/lib/cn"

interface HeadingAnchorProps {
  id: string
}

/** Align the copy control with the first line, even when the heading wraps. */
export function HeadingAnchor({ id }: HeadingAnchorProps) {
  const t = useTranslations("ArticleMeta")
  const { state, copy } = useCopyToClipboard()
  const isCopied = state === "copied"
  const isFailed = state === "failed"
  const label = isFailed ? t("copyFailed") : isCopied ? t("copiedButton") : t("copyHeadingLink")

  const handleClick = useCallback(() => {
    void copy(() => `${window.location.origin}${window.location.pathname}#${id}`)
  }, [copy, id])

  return (
    <button
      type="button"
      data-heading-anchor=""
      aria-label={label}
      aria-busy={state === "pending"}
      onClick={handleClick}
      className={cn(
        "absolute top-[0.5lh] size-11 -translate-y-1/2 max-lg:right-0 lg:-left-8 lg:size-6",
        "text-muted-foreground hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100 flex items-center justify-center border-none bg-transparent p-0 opacity-0 transition-opacity focus-visible:outline-foreground focus-visible:outline-2 focus-visible:outline-offset-2",
        isFailed && "text-destructive",
      )}>
      <span className="t-icon-swap" data-state={isCopied ? "b" : "a"} aria-hidden="true">
        <span className="t-icon" data-icon="a">
          {isFailed ? (
            <CircleAlert className="size-3.5 sm:size-4" />
          ) : (
            <Link2 className="size-3.5 sm:size-4" />
          )}
        </span>
        <span className="t-icon" data-icon="b">
          <Check className="size-3.5 sm:size-4" />
        </span>
      </span>
      <span className="sr-only" aria-live="polite">
        {state === "idle" ? "" : label}
      </span>
    </button>
  )
}

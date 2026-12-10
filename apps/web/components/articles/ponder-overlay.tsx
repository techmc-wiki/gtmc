"use client"

import type { InputWindowView, OverlaySnapshot } from "@gtmc/ponder"
import { Mouse, MouseLeft, MouseRight } from "lucide-react"
import { useTranslations } from "next-intl"

import { PonderItemIcon } from "@/components/articles/ponder-item-icon"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { cn } from "@/lib/cn"

const POINTING_TRANSLATE: Record<InputWindowView["pointing"], string> = {
  down: "translate(-50%, calc(-100% - 8px))",
  up: "translate(-50%, 8px)",
  left: "translate(8px, -50%)",
  right: "translate(calc(-100% - 8px), -50%)",
}

const SPEECH_BOX_CLASS =
  "border-tech-line bg-surface-overlay/95 text-tech-main inline-flex items-center gap-1 border px-1.5 py-1 text-sm leading-snug"

export function PonderOverlay({ snapshot }: { snapshot: OverlaySnapshot }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {snapshot.texts.map((text) => (
        <div
          key={text.key}
          className="absolute"
          style={{
            left: text.box.right === undefined ? text.box.left : undefined,
            right: text.box.right,
            top: text.box.top,
            maxWidth: text.box.maxWidth,
            opacity: text.opacity,
          }}>
          <div
            className="border-tech-line bg-surface-overlay/95 text-tech-main border border-l-2 px-2 py-1 text-sm leading-snug whitespace-pre-wrap"
            style={{ borderLeftColor: text.color }}>
            {text.text}
          </div>
        </div>
      ))}

      {snapshot.texts.map((text) =>
        text.connector ? (
          <div
            key={`${text.key}-connector`}
            aria-hidden
            className="absolute"
            style={{
              left: text.connector.x,
              top: text.connector.y,
              width: text.connector.length,
              height: 1,
              backgroundColor: text.color,
            }}
          />
        ) : null,
      )}

      {snapshot.inputs.map((input) => (
        <div
          key={input.key}
          className="absolute"
          style={{ left: input.x, top: input.y, opacity: input.opacity }}>
          <div style={{ transform: POINTING_TRANSLATE[input.pointing] }}>
            <InputWindow input={input} />
          </div>
        </div>
      ))}
    </div>
  )
}

function InputWindow({ input }: { input: InputWindowView }) {
  const t = useTranslations("PonderViewer")
  const iconClass = "size-4 shrink-0"
  const actionIcon =
    input.action === "left" ? (
      <span className="inline-flex items-center">
        <MouseLeft aria-hidden className={iconClass} />
        <span className="sr-only">{t("leftClick")}</span>
      </span>
    ) : input.action === "right" ? (
      <span className="inline-flex items-center">
        <MouseRight aria-hidden className={iconClass} />
        <span className="sr-only">{t("rightClick")}</span>
      </span>
    ) : input.action === "scroll" ? (
      <span className="inline-flex items-center">
        <Mouse aria-hidden className={iconClass} />
        <span className="sr-only">{t("scroll")}</span>
      </span>
    ) : null

  return (
    <div className={cn(SPEECH_BOX_CLASS, "shadow-sm")}>
      {input.modifier === "sneak" ? <Kbd>Shift</Kbd> : null}
      {input.modifier === "ctrl" ? <Kbd>Ctrl</Kbd> : null}
      {actionIcon}
      {input.item ? <PonderItemIcon item={input.item} className="size-4" /> : null}
    </div>
  )
}

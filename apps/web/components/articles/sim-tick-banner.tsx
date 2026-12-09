"use client"

import { type ReactNode, useState } from "react"
import { createPortal } from "react-dom"

export interface SimTickBannerProps {
  /** The Ponder canvas; the banner sits at its top centre. */
  canvas: HTMLCanvasElement | null
  tick: number
  text: string
}

/** Briefly announces a new game tick over the canvas; silent on mount. */
export function SimTickBanner({ canvas, tick, text }: SimTickBannerProps): ReactNode {
  const [last, setLast] = useState(tick)
  const [changed, setChanged] = useState(false)
  if (tick !== last) {
    setLast(tick)
    setChanged(true)
  }
  const host = canvas?.parentElement
  if (!host || !changed) return null
  return createPortal(
    <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
      <span
        key={tick}
        className="animate-tick-banner bg-surface-overlay/90 border-tech-signal/60 text-tech-main-dark border px-3 py-1 font-mono text-xs font-semibold tabular-nums shadow-sm backdrop-blur-sm">
        {text}
      </span>
    </div>,
    host,
  )
}

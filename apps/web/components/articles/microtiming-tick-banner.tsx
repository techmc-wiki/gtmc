"use client"

import type { ReactNode } from "react"
import { createPortal } from "react-dom"

export interface MicrotimingTickBannerProps {
  /** The Ponder canvas; the banner sits at its top centre. */
  canvas: HTMLCanvasElement | null
  tick: number
  text: string
}

/**
 * Announces a new game tick over the canvas. The keyed span restarts the CSS
 * animation per tick and ends hidden, so the banner needs no state at all.
 */
export function MicrotimingTickBanner({
  canvas,
  tick,
  text,
}: MicrotimingTickBannerProps): ReactNode {
  const host = canvas?.parentElement
  if (!host) return null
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

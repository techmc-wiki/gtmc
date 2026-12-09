"use client"

import type { Phase } from "@gtmc/microtiming/wire"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { type ReactNode, useState } from "react"
import { createPortal } from "react-dom"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"

/** Stages of one game tick in execution order; player input lands between ticks. */
export const STAGES = [
  "input",
  "tileTicks",
  "randomTicks",
  "blockEvents",
  "entities",
  "blockEntities",
] as const

export type Stage = (typeof STAGES)[number]

export const STAGE_OF_PHASE: Record<Phase, Stage> = {
  between_ticks: "input",
  "blockTicks.collect": "tileTicks",
  "blockTicks.run": "tileTicks",
  randomTicks: "randomTicks",
  blockEvents: "blockEvents",
  entities: "entities",
  blockEntities: "blockEntities",
}

export interface SimLogNavProps {
  tick: number
  tickLabel: string
  /** "current / total" of the playback unit: ticks in tick mode, visible events in event mode. */
  position: string
  /** Running stage; null in tick mode, where a frame spans the whole tick, which hides the row. */
  stage: Stage | null
  /** Current event in words; null in tick mode. */
  event: string | null
  /** Null disables the button. */
  onPrevious: (() => void) | null
  onNext: (() => void) | null
  labels: { previous: string; next: string; stages: Record<Stage, string> }
}

/** Sidebar head: back/next, the current game tick, and the tick stage that is running. */
export function SimLogNav({
  tick,
  tickLabel,
  position,
  stage,
  event,
  onPrevious,
  onNext,
  labels,
}: SimLogNavProps): ReactNode {
  return (
    <div className="border-tech-line space-y-1.5 border-b px-2 py-2">
      <div className="flex items-center gap-1">
        <IconButton
          className="size-7"
          label={labels.previous}
          onClick={onPrevious ?? undefined}
          disabled={!onPrevious}>
          <ChevronLeft aria-hidden />
        </IconButton>
        <span
          key={tick}
          aria-live="polite"
          className="animate-tick-flash text-tech-main-dark px-1.5 py-0.5 font-mono text-sm font-semibold tabular-nums">
          {tickLabel}
        </span>
        <IconButton
          className="size-7"
          label={labels.next}
          onClick={onNext ?? undefined}
          disabled={!onNext}>
          <ChevronRight aria-hidden />
        </IconButton>
        <span className="text-tech-main/60 ml-auto font-mono text-xs tabular-nums">{position}</span>
      </div>
      {stage ? (
        <ol className="m-0 flex list-none flex-wrap gap-0.5 p-0 font-mono text-[11px]">
          {STAGES.map((entry) => (
            <li
              key={entry}
              aria-current={entry === stage ? "step" : undefined}
              className={cn(
                "px-1",
                entry === stage ? "bg-tech-signal text-tech-signal-ink" : "text-tech-main/45",
              )}>
              {labels.stages[entry]}
            </li>
          ))}
        </ol>
      ) : null}
      {event ? (
        <p className="text-tech-main m-0 truncate font-mono text-xs" title={event}>
          {event}
        </p>
      ) : null}
    </div>
  )
}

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

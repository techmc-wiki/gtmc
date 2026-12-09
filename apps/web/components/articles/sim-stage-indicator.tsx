"use client"

import type { Phase } from "@gtmc/microtiming/wire"
import type { ReactNode } from "react"
import { createPortal } from "react-dom"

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

export interface SimStageIndicatorProps {
  /** The Ponder canvas; the indicator sits in its top-left corner. */
  canvas: HTMLCanvasElement | null
  tickLabel: string
  /** Highlighted stage; null in tick mode, where a frame spans the whole tick. */
  stage: Stage | null
  stageLabels: Record<Stage, string>
}

/** The current game tick and the tick stages, with the running one lit. */
export function SimStageIndicator({
  canvas,
  tickLabel,
  stage,
  stageLabels,
}: SimStageIndicatorProps): ReactNode {
  const host = canvas?.parentElement
  if (!host) return null
  return createPortal(
    <div className="bg-surface-overlay/85 border-tech-line pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1 border px-2 py-1 font-mono text-[11px] backdrop-blur-sm">
      <span className="text-tech-main-dark mr-1 font-semibold tabular-nums">{tickLabel}</span>
      {STAGES.map((entry) => (
        <span
          key={entry}
          className={cn(
            "px-1",
            entry === stage ? "bg-tech-signal text-tech-bg" : "text-tech-main/45",
          )}>
          {stageLabels[entry]}
        </span>
      ))}
    </div>,
    host,
  )
}

"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { useCallback } from "react"

import { cn } from "@/lib/cn"
import type { LiveSource } from "@/lib/microtiming/live-source"
import { copyAsText, type LogFilter, type LogLine } from "@/lib/microtiming/log"

import type { LiveTrack } from "./microtiming-live-track"
import { TraceControls } from "./microtiming-log-panel"
import { TraceRows } from "./microtiming-log-rows"
import { PlayerPanel } from "./microtiming-panel"
import { MicrotimingQueuePanel } from "./microtiming-queue"
import type { LiveTranslate } from "./use-live-labels"

interface LiveQueuePanelProps {
  title: string
  track: LiveTrack | null
  stepIndex: number
  currentTick: number | undefined
  fallbackTick: number
  source: LiveSource
  expanded: boolean | undefined
  onHover: (positions: readonly Pos[]) => void
  onSelectStep: (step: number) => void
  label: LiveTranslate
}

/** The queue registrations at the shown step, in its own accordion panel. */
export function LiveQueuePanel({
  track,
  stepIndex,
  currentTick,
  fallbackTick,
  source,
  expanded,
  onHover,
  onSelectStep,
  label,
  title,
}: LiveQueuePanelProps) {
  const queue = track
    ? {
        state: track.queue.at(stepIndex),
        tick: currentTick ?? fallbackTick,
        stepIndex,
        fromStep: 0,
        selectable: true,
      }
    : null
  return (
    <PlayerPanel
      title={title}
      className={cn(
        "border-border border-b",
        expanded && "flex max-h-1/2 min-h-0 shrink-0 flex-col",
      )}
      defaultOpen>
      <div className={cn(expanded && "h-full overflow-y-auto")}>
        <MicrotimingQueuePanel
          queue={queue}
          manifest={source}
          onHover={onHover}
          onSelectStep={onSelectStep}
          label={label}
        />
      </div>
    </PlayerPanel>
  )
}

interface LiveTracePanelProps {
  title: string
  expanded: boolean | undefined
  traceOpen: boolean
  onTraceOpenChange: (open: boolean) => void
  eventMode: boolean
  track: LiveTrack | null
  filter: LogFilter
  onFilterChange: (filter: LogFilter) => void
  lang: "zh" | "en"
  stepIndex: number
  playing: boolean
  shell: HTMLDivElement | null
  label: LiveTranslate
  onSelectStep: (step: number) => void
  onHover: (positions: readonly Pos[]) => void
  eventModeHint: string
  emptyText: string
}

/** The trace log panel: the event's lines, or why there are none yet. */
export function LiveTracePanel({
  title,
  expanded,
  traceOpen,
  onTraceOpenChange,
  eventMode,
  track,
  filter,
  onFilterChange,
  lang,
  stepIndex,
  playing,
  shell,
  label,
  onSelectStep,
  onHover,
  eventModeHint,
  emptyText,
}: LiveTracePanelProps) {
  const onSelectLine = useCallback(
    (line: LogLine) => {
      if (line.step !== null) onSelectStep(line.step)
    },
    [onSelectStep],
  )
  return (
    <PlayerPanel
      title={title}
      defaultOpen
      open={expanded ? traceOpen : undefined}
      onOpenChange={expanded ? onTraceOpenChange : undefined}
      className={expanded ? "border-border flex min-h-0 flex-1 flex-col" : undefined}
      actions={
        eventMode && track ? (
          <TraceControls
            filter={filter}
            onFilterChange={onFilterChange}
            onCopy={() => {
              void navigator.clipboard.writeText(
                copyAsText(track.event.projection.view, filter, lang),
              )
            }}
            portal={shell}
            label={label}
          />
        ) : null
      }>
      {!eventMode ? (
        <p className="text-muted-foreground px-2 py-3 font-mono text-xs">{eventModeHint}</p>
      ) : track ? (
        <TraceRows
          lines={track.lines}
          stepIndex={stepIndex}
          selectable
          following={playing}
          onSelectLine={onSelectLine}
          onHover={onHover}
          className={expanded ? "h-full min-h-0" : "h-[min(24rem,50vh)]"}
        />
      ) : (
        <p className="text-muted-foreground px-2 py-3 font-mono text-xs">{emptyText}</p>
      )}
    </PlayerPanel>
  )
}

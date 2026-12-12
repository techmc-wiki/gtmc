"use client"

import type { LiveManifest, Pos } from "@gtmc/microtiming/wire"

import { cn } from "@/lib/cn"
import { copyAsText, type LogFilter } from "@/lib/microtiming/log"

import type { LiveEvent, LiveTrack } from "./microtiming-live-track"
import { MicrotimingLogPanel, TraceControls } from "./microtiming-log-panel"
import { PlayerPanel } from "./microtiming-panel"
import { MicrotimingQueuePanel } from "./microtiming-queue"
import type { LiveTranslate } from "./use-live-labels"

interface LiveQueuePanelProps {
  title: string
  track: LiveTrack | null
  stepIndex: number
  currentTick: number | undefined
  fallbackTick: number
  manifest: LiveManifest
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
  manifest,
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
          manifest={manifest}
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
  event: LiveEvent | null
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
  event,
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
  return (
    <PlayerPanel
      title={title}
      defaultOpen
      open={expanded ? traceOpen : undefined}
      onOpenChange={expanded ? onTraceOpenChange : undefined}
      className={expanded ? "border-border flex min-h-0 flex-1 flex-col" : undefined}
      actions={
        eventMode && event ? (
          <TraceControls
            filter={filter}
            onFilterChange={onFilterChange}
            onCopy={() => {
              void navigator.clipboard.writeText(copyAsText(event.projection.view, filter, lang))
            }}
            portal={shell}
            label={label}
          />
        ) : null
      }>
      {!eventMode ? (
        <p className="text-muted-foreground px-2 py-3 font-mono text-xs">{eventModeHint}</p>
      ) : event ? (
        <MicrotimingLogPanel
          run={{
            run: event.projection,
            stepIndex,
            selectable: true,
            following: playing,
            status: "ready",
            error: null,
          }}
          filter={filter}
          onSelectLine={(line) => {
            if (line.step !== null) onSelectStep(line.step)
          }}
          onHover={onHover}
          lang={lang}
          className={expanded ? "h-full min-h-0" : undefined}
        />
      ) : (
        <p className="text-muted-foreground px-2 py-3 font-mono text-xs">{emptyText}</p>
      )}
    </PlayerPanel>
  )
}

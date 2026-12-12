"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { Copy, Funnel } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, useCallback, useMemo } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn/popover"
import { cn } from "@/lib/cn"
import {
  buildLogLines,
  currentLineIndex,
  DEFAULT_LOG_FILTER,
  LOG_KIND_COLORS,
  type LogFilter,
  type LogKind,
  type LogLine,
} from "@/lib/microtiming/log"
import type { PinnedRun, RunData } from "@/lib/microtiming/playback"

import { KindDot, TraceRows } from "./microtiming-log-rows"

/** The run the log shows: the focused pinned run, or the one the player is walking. */
export interface LogRunView {
  readonly run: Pick<RunData, "view" | "steps"> | null
  readonly stepIndex: number
  readonly selectable: boolean
  readonly following: boolean
  readonly status: PinnedRun["status"]
  readonly error: string | null
}

export interface MicrotimingLogPanelProps {
  /** Null while no run exists: the panel then only explains how to start one. */
  run: LogRunView | null
  /** Body sizing; fullscreen lets the log fill its column instead of the inline height. */
  className?: string
  filter: LogFilter
  onSelectLine: (line: LogLine) => void
  onHover: (positions: readonly Pos[]) => void
  lang: "zh" | "en"
}

/** The filter and copy controls the viewer renders in the trace panel's header. */
export interface TraceControlsProps {
  filter: LogFilter
  onFilterChange: (next: LogFilter) => void
  onCopy: () => void
  /** Where popups mount; the fullscreen element while fullscreen, else the page. */
  portal: HTMLElement | null
  label: (key: string, fallback: string) => string
}

const TOGGLE_CLASS =
  "border-border text-muted-foreground aria-pressed:border-info aria-pressed:bg-info/10 aria-pressed:text-info border px-1.5 py-0.5 font-mono text-xs leading-4"

const KINDS = [
  ["tick", "tick"],
  ["blockEvent", "block event"],
  ["nc", "NC"],
  ["pp", "PP"],
  ["write", "write"],
] as const satisfies ReadonlyArray<readonly [LogKind, string]>

type Label = TraceControlsProps["label"]
type FilterProps = Pick<TraceControlsProps, "filter" | "onFilterChange"> & { label: Label }

/** The trace panel's header controls: the kind filter and the copy button. */
export function TraceControls({
  filter,
  onFilterChange,
  onCopy,
  portal,
  label,
}: TraceControlsProps) {
  const hiddenKinds = Object.values(filter.kinds).filter((visible) => !visible).length
  const nonDefault =
    filter.detail !== DEFAULT_LOG_FILTER.detail ||
    filter.showIneffective !== DEFAULT_LOG_FILTER.showIneffective ||
    (Object.keys(filter.kinds) as LogKind[]).some(
      (kind) => filter.kinds[kind] !== DEFAULT_LOG_FILTER.kinds[kind],
    )
  const filterLabel = label("filter", "filter")

  return (
    <>
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={hiddenKinds > 0 ? `${filterLabel} (${hiddenKinds})` : filterLabel}
              className={cn(
                "hover:bg-accent relative grid size-6 place-items-center",
                nonDefault && "text-info",
              )}
            />
          }>
          <Funnel aria-hidden className="size-4" />
          {nonDefault ? (
            <span className="bg-info absolute top-1 right-1 size-1 rounded-full" />
          ) : null}
        </PopoverTrigger>
        <PopoverContent align="end" container={portal} className="w-64 p-3">
          <TraceFilter filter={filter} onFilterChange={onFilterChange} label={label} />
        </PopoverContent>
      </Popover>

      <IconButton className="size-6" label={label("copy", "copy as text")} onClick={onCopy}>
        <Copy aria-hidden />
      </IconButton>
    </>
  )
}

function TraceFilter({ filter, onFilterChange, label }: FilterProps) {
  const setDetail = (detail: LogFilter["detail"]) => onFilterChange({ ...filter, detail })
  const setKind = (kind: LogKind, checked: boolean) =>
    onFilterChange({ ...filter, kinds: { ...filter.kinds, [kind]: checked } })

  return (
    <>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-foreground text-sm font-semibold">{label("filter", "filter")}</span>
        <button
          type="button"
          className="text-muted-foreground hover:text-info font-mono text-xs"
          onClick={() => onFilterChange(DEFAULT_LOG_FILTER)}>
          {label("reset", "reset")}
        </button>
      </div>
      <div className="flex flex-col">
        {KINDS.map(([kind, fallback]) => (
          <label
            key={kind}
            className="text-foreground flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              className="accent-info size-3.5 shrink-0"
              checked={filter.kinds[kind]}
              onChange={(event) => setKind(kind, event.target.checked)}
            />
            <KindDot color={LOG_KIND_COLORS[kind]} />
            {label(`kinds.${kind}`, fallback)}
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <fieldset
          className="m-0 flex items-center gap-1 border-0 p-0"
          aria-label={label("detail.label", "detail")}>
          {(["compact", "full"] as const).map((detail) => (
            <button
              key={detail}
              type="button"
              aria-pressed={filter.detail === detail}
              className={TOGGLE_CLASS}
              onClick={() => setDetail(detail)}>
              {label(`detail.${detail}`, detail)}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          aria-pressed={filter.showIneffective}
          className={TOGGLE_CLASS}
          onClick={() => onFilterChange({ ...filter, showIneffective: !filter.showIneffective })}>
          {label("showIneffective", "show ineffective")}
        </button>
      </div>
    </>
  )
}

/** The focused run's events, one row per line: the log view, beside the stage. */
export const MicrotimingLogPanel = memo(function MicrotimingLogPanel({
  run,
  filter,
  onSelectLine,
  onHover,
  lang,
  className,
}: MicrotimingLogPanelProps) {
  const t = useTranslations("ponderPlayback")
  const label = useCallback(
    (key: string, fallback: string) => (t.has(key) ? t(key) : fallback),
    [t],
  )
  const lines = useMemo(
    () => (run?.run ? buildLogLines(run.run.view, run.run.steps, filter, lang) : []),
    [run, filter, lang],
  )
  const current = useMemo(() => (run ? currentLineIndex(lines, run.stepIndex) : 0), [lines, run])

  return (
    <div className={cn("flex w-full min-w-0 flex-col", className ?? "h-[min(24rem,50vh)]")}>
      <div className="min-h-0 flex-1">
        {run === null || run.run === null ? (
          <p className="text-muted-foreground px-2 py-3 font-mono text-xs">
            {run?.status === "loading"
              ? label("loading", "Loading events…")
              : label("idle", "Choose an action")}
          </p>
        ) : run.status === "failed" ? (
          <p className="text-destructive px-2 py-3 font-mono text-xs whitespace-pre-wrap">
            {run.error}
          </p>
        ) : (
          <TraceRows
            className="h-full"
            lines={lines}
            current={current}
            stepIndex={run.stepIndex}
            selectable={run.selectable}
            following={run.following}
            loading={false}
            hasFrames
            onSelectLine={onSelectLine}
            onHover={onHover}
            label={label}
          />
        )}
      </div>
    </div>
  )
})

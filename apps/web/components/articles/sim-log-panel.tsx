"use client"

import type { Pos, Step, TraceViewFrame } from "@gtmc/microtiming/wire"
import { Copy, Funnel } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, useCallback, useMemo } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select"
import { cn } from "@/lib/cn"
import {
  buildLogLines,
  currentLineIndex,
  DEFAULT_LOG_FILTER,
  LOG_KIND_COLORS,
  type LogFilter,
  type LogKind,
  type LogLine,
} from "@/lib/ponder/sim/log"

import { KindDot, TraceRows } from "./sim-log-rows"

export interface SimLogPanelProps {
  /** Label of the branch currently shown, for example "lever" or "auto". */
  edgeLabel: string | null
  frames: readonly TraceViewFrame[] | null
  steps: readonly Step[] | null
  stepIndex: number
  selectable: boolean
  following: boolean
  onSelectLine: (line: LogLine) => void
  filter: LogFilter
  onFilterChange: (next: LogFilter) => void
  onHover: (positions: readonly Pos[]) => void
  onCopy: () => void
  history: readonly { id: string; label: string }[]
  activeHistoryId: string
  onSelectHistory: (id: string) => void
  /** Where popups mount; the fullscreen element while fullscreen, else the page. */
  portal: HTMLElement | null
  loading: boolean
  lang: "zh" | "en"
}

const HISTORY_LIMIT = 64
const EARLIER = "__earlier__"
const TOGGLE_CLASS =
  "border-tech-line text-tech-main aria-pressed:border-tech-signal aria-pressed:bg-tech-signal/10 aria-pressed:text-tech-signal border px-1.5 py-0.5 font-mono text-xs leading-4"

const KINDS = [
  ["tick", "tick"],
  ["blockEvent", "block event"],
  ["nc", "NC"],
  ["pp", "PP"],
  ["write", "write"],
] as const satisfies ReadonlyArray<readonly [LogKind, string]>

type Label = (key: string, fallback: string) => string
type HeaderProps = Pick<
  SimLogPanelProps,
  | "edgeLabel"
  | "history"
  | "activeHistoryId"
  | "onSelectHistory"
  | "portal"
  | "filter"
  | "onFilterChange"
  | "onCopy"
> & { label: Label }
type FilterProps = Pick<SimLogPanelProps, "filter" | "onFilterChange"> & { label: Label }

function TraceHeader({
  edgeLabel,
  history,
  activeHistoryId,
  onSelectHistory,
  portal,
  filter,
  onFilterChange,
  onCopy,
  label,
}: HeaderProps) {
  const visibleHistory = history.length > HISTORY_LIMIT ? history.slice(-HISTORY_LIMIT) : history
  const earlierCount = history.length - visibleHistory.length
  const activeEarlier =
    earlierCount > 0 && !visibleHistory.some((run) => run.id === activeHistoryId)
  const hiddenKinds = Object.values(filter.kinds).filter((visible) => !visible).length
  const nonDefault =
    filter.detail !== DEFAULT_LOG_FILTER.detail ||
    filter.effective !== DEFAULT_LOG_FILTER.effective ||
    (Object.keys(filter.kinds) as LogKind[]).some(
      (kind) => filter.kinds[kind] !== DEFAULT_LOG_FILTER.kinds[kind],
    )
  const filterLabel = label("filter", "filter")

  return (
    <header className="border-tech-line flex items-center gap-1.5 border-b px-2 py-1.5">
      <span className="text-tech-main/65 shrink-0 font-mono text-xs tracking-[0.06em] uppercase">
        {label("trace", "trace")}
      </span>
      {edgeLabel === null ? null : (
        <span className="text-tech-main/55 min-w-0 truncate font-mono text-xs">{edgeLabel}</span>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {history.length > 0 ? (
          <Select value={activeHistoryId} onValueChange={onSelectHistory}>
            <SelectTrigger
              size="sm"
              aria-label={label("history", "run history")}
              className="h-6 max-w-28 min-w-0 font-mono text-xs">
              <SelectValue placeholder={label("history", "run history")} />
            </SelectTrigger>
            <SelectContent container={portal}>
              {earlierCount > 0 ? (
                <SelectItem value={EARLIER} disabled>
                  {label("earlier", "earlier runs")} ({earlierCount})
                </SelectItem>
              ) : null}
              {activeEarlier ? (
                <SelectItem value={activeHistoryId}>
                  {history.find((run) => run.id === activeHistoryId)?.label ?? activeHistoryId}
                </SelectItem>
              ) : null}
              {visibleHistory.map((run) => (
                <SelectItem key={run.id} value={run.id}>
                  {run.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={hiddenKinds > 0 ? `${filterLabel} (${hiddenKinds})` : filterLabel}
              className={cn(
                "hover:bg-accent relative grid size-6 place-items-center",
                nonDefault && "text-tech-signal",
              )}>
              <Funnel aria-hidden className="size-4" />
              {nonDefault ? (
                <span className="bg-tech-signal absolute top-1 right-1 size-1 rounded-full" />
              ) : null}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" container={portal} className="w-64 p-3">
            <TraceFilter filter={filter} onFilterChange={onFilterChange} label={label} />
          </PopoverContent>
        </Popover>

        <IconButton className="size-6" label={label("copy", "copy as text")} onClick={onCopy}>
          <Copy aria-hidden />
        </IconButton>
      </div>
    </header>
  )
}

function TraceFilter({ filter, onFilterChange, label }: FilterProps) {
  const setDetail = (detail: LogFilter["detail"]) => onFilterChange({ ...filter, detail })
  const setKind = (kind: LogKind, checked: boolean) =>
    onFilterChange({ ...filter, kinds: { ...filter.kinds, [kind]: checked } })

  return (
    <>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <span className="text-tech-main-dark text-sm font-semibold">
          {label("filter", "filter")}
        </span>
        <button
          type="button"
          className="text-tech-main/60 hover:text-tech-signal font-mono text-xs"
          onClick={() => onFilterChange(DEFAULT_LOG_FILTER)}>
          {label("reset", "reset")}
        </button>
      </div>
      <div className="flex flex-col">
        {KINDS.map(([kind, fallback]) => (
          <label
            key={kind}
            className="text-tech-main-dark flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input
              type="checkbox"
              className="accent-tech-signal size-3.5 shrink-0"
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
          aria-pressed={!filter.effective}
          className={TOGGLE_CLASS}
          onClick={() => onFilterChange({ ...filter, effective: !filter.effective })}>
          {label("showIneffective", "show ineffective")}
        </button>
      </div>
      <p className="text-tech-main/55 m-0 mt-2 text-xs">
        {label("filterNote", "Playback follows these filters.")}
      </p>
    </>
  )
}

export const SimLogPanel = memo(function SimLogPanel({
  edgeLabel,
  frames,
  steps,
  stepIndex,
  selectable,
  following,
  onSelectLine,
  filter,
  onFilterChange,
  onHover,
  onCopy,
  history,
  activeHistoryId,
  onSelectHistory,
  portal,
  loading,
  lang,
}: SimLogPanelProps) {
  const t = useTranslations("ponderPlayback")
  const label = useCallback(
    (key: string, fallback: string) => (t.has(key) ? t(key) : fallback),
    [t],
  )
  const lines = useMemo(
    () => (frames ? buildLogLines(frames, steps ?? [], filter, lang) : []),
    [frames, steps, filter, lang],
  )

  return (
    <section className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <TraceHeader
        edgeLabel={edgeLabel}
        history={history}
        activeHistoryId={activeHistoryId}
        onSelectHistory={onSelectHistory}
        portal={portal}
        filter={filter}
        onFilterChange={onFilterChange}
        onCopy={onCopy}
        label={label}
      />
      <TraceRows
        lines={lines}
        current={currentLineIndex(lines, stepIndex)}
        stepIndex={stepIndex}
        selectable={selectable}
        following={following}
        loading={loading}
        hasFrames={frames !== null}
        onSelectLine={onSelectLine}
        onHover={onHover}
        label={label}
      />
    </section>
  )
})

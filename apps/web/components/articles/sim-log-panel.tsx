"use client"

import type { PlayMode } from "@gtmc/microtiming/ponder"
import type { Pos } from "@gtmc/microtiming/wire"
import { Check, Copy, Funnel, ListPlus } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, useCallback } from "react"

import { IconButton } from "@/components/ui/icon-button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/shadcn/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn/popover"
import { cn } from "@/lib/cn"
import {
  DEFAULT_LOG_FILTER,
  LOG_KIND_COLORS,
  type LogFilter,
  type LogKind,
  type LogLine,
} from "@/lib/ponder/sim/log"
import type { ActiveRun, PinnedRun } from "@/lib/ponder/sim/playback"

import { KindDot, TraceStep } from "./sim-log-rows"

export interface SimLogPanelProps {
  live: {
    id: string
    label: string
    mode: PlayMode
    action: string | null
    run: ActiveRun | null
    stepIndex: number
  } | null
  steps: readonly PinnedRun[]
  history: readonly { id: string; label: string }[]
  onToggleStep: (id: string) => void
  onFocusStep: (id: string | null) => void
  focusedStepId: string | null
  filter: LogFilter
  onFilterChange: (next: LogFilter) => void
  onSelectLine: (line: LogLine) => void
  onHover: (positions: readonly Pos[]) => void
  onCopy: () => void
  portal: HTMLElement | null
  lang: "zh" | "en"
}

const HISTORY_LIMIT = 64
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
  "history" | "live" | "steps" | "onToggleStep" | "portal" | "filter" | "onFilterChange" | "onCopy"
> & { label: Label }
type FilterProps = Pick<SimLogPanelProps, "filter" | "onFilterChange"> & { label: Label }

function TraceHeader({
  history,
  live,
  steps,
  onToggleStep,
  portal,
  filter,
  onFilterChange,
  onCopy,
  label,
}: HeaderProps) {
  const visibleHistory = history.length > HISTORY_LIMIT ? history.slice(-HISTORY_LIMIT) : history
  const earlierCount = history.length - visibleHistory.length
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
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Popover>
          <PopoverTrigger asChild>
            <IconButton
              className="size-6"
              label={label("stack.add", "Add step")}
              disabled={history.length === 0}>
              <ListPlus aria-hidden />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent align="end" container={portal} className="w-64 p-0">
            <Command>
              <CommandInput placeholder={label("stack.search", "Search runs")} />
              <CommandList>
                <CommandEmpty>{label("stack.empty", "No runs to add")}</CommandEmpty>
                <CommandGroup>
                  {visibleHistory.map((run) => {
                    const pinned = steps.some((step) => step.id === run.id)
                    return (
                      <CommandItem
                        key={run.id}
                        value={run.id}
                        disabled={run.id === live?.id}
                        data-checked={pinned}
                        onSelect={() => onToggleStep(run.id)}>
                        <span className="min-w-0 flex-1 truncate">{run.label}</span>
                        {pinned ? <Check aria-hidden className="ml-auto" /> : null}
                      </CommandItem>
                    )
                  })}
                  {earlierCount > 0 ? (
                    <CommandItem value="__earlier__" disabled>
                      {label("earlier", "earlier runs")} ({earlierCount})
                    </CommandItem>
                  ) : null}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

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
    </>
  )
}

export const SimLogPanel = memo(function SimLogPanel({
  live,
  steps,
  history,
  onToggleStep,
  onFocusStep,
  focusedStepId,
  filter,
  onFilterChange,
  onSelectLine,
  onHover,
  onCopy,
  portal,
  lang,
}: SimLogPanelProps) {
  const t = useTranslations("ponderPlayback")
  const label = useCallback(
    (key: string, fallback: string) => (t.has(key) ? t(key) : fallback),
    [t],
  )

  return (
    <section
      aria-label={label("trace", "trace")}
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      <TraceHeader
        history={history}
        live={live}
        steps={steps}
        onToggleStep={onToggleStep}
        portal={portal}
        filter={filter}
        onFilterChange={onFilterChange}
        onCopy={onCopy}
        label={label}
      />
      <div className="custom-bottom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {live ? (
          <TraceStep
            step={{
              id: live.id,
              title: live.label,
              mode: live.mode,
              action: live.action,
              live: true,
              run: live.run,
              stepIndex: live.stepIndex,
              selectable: true,
              following: true,
              status: "ready",
              error: null,
              focused: focusedStepId === live.id,
            }}
            filter={filter}
            lang={lang}
            onFocus={() => onFocusStep(live.id)}
            onSelectLine={onSelectLine}
            onHover={onHover}
            label={label}
          />
        ) : null}
        {steps.map((step) => (
          <TraceStep
            key={step.id}
            step={{
              id: step.id,
              title: step.label,
              mode: step.mode,
              action: step.action,
              live: false,
              run: step.run,
              stepIndex: (step.run?.steps.length ?? 0) - 1,
              selectable: false,
              following: false,
              status: step.status,
              error: step.error,
              focused: focusedStepId === step.id,
            }}
            filter={filter}
            lang={lang}
            onFocus={() => onFocusStep(step.id)}
            onRemove={() => onToggleStep(step.id)}
            onSelectLine={onSelectLine}
            onHover={onHover}
            label={label}
          />
        ))}
        {live === null && steps.length === 0 ? (
          <p className="text-tech-main/55 px-2 py-3 font-mono text-xs">
            {label("idle", "Choose an action")}
          </p>
        ) : null}
      </div>
    </section>
  )
})

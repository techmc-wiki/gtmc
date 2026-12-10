"use client"

import type { PlayMode } from "@gtmc/microtiming/ponder"
import { Check, ListPlus, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, useCallback } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Badge } from "@/components/ui/shadcn/badge"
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
import type { PinnedRun } from "@/lib/ponder/sim/playback"

export interface SimStackLive {
  readonly id: string
  readonly label: string
  readonly mode: PlayMode
  readonly action: string | null
}

export interface SimStackPanelProps {
  live: SimStackLive | null
  steps: readonly PinnedRun[]
  history: readonly { id: string; label: string }[]
  focusedStepId: string | null
  onFocusStep: (id: string | null) => void
  onToggleStep: (id: string) => void
  /** Where popups mount; the fullscreen element while fullscreen, else the page. */
  portal: HTMLElement | null
}

const HISTORY_LIMIT = 64

type Label = (key: string, fallback: string) => string

/** The runs pinned beside the action panel: focus one to read its log, or drop it. */
export const SimStackPanel = memo(function SimStackPanel(props: SimStackPanelProps) {
  const { live, steps, history, focusedStepId, onFocusStep, onToggleStep, portal } = props
  const t = useTranslations("ponderPlayback")
  const label = useCallback(
    (key: string, fallback: string) => (t.has(key) ? t(key) : fallback),
    [t],
  )
  const visibleHistory = history.length > HISTORY_LIMIT ? history.slice(-HISTORY_LIMIT) : history
  const earlierCount = history.length - visibleHistory.length
  const count = (live ? 1 : 0) + steps.length

  return (
    <section
      aria-label={label("stack.title", "Runs")}
      className="border-tech-line bg-surface-overlay flex max-h-56 min-h-0 w-full shrink-0 flex-col border-t border-b-0 @2xl:w-56 @2xl:border-x @2xl:border-t-0">
      <header className="border-tech-line flex shrink-0 items-center gap-1 border-b px-2 py-1">
        <span className="text-tech-main/65 truncate font-mono text-xs tracking-[0.06em] uppercase">
          {label("stack.title", "Runs")}
        </span>
        {count > 0 ? (
          <span className="text-tech-main/45 shrink-0 font-mono text-xs">{count}</span>
        ) : null}
        <Popover>
          <PopoverTrigger asChild>
            <IconButton
              className="ml-auto size-6 shrink-0"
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
      </header>
      <div className="custom-bottom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {live ? (
          <RunRow
            title={live.label}
            mode={live.mode}
            action={live.action}
            live
            status="ready"
            focused={focusedStepId === live.id}
            onFocus={() => onFocusStep(live.id)}
            label={label}
          />
        ) : null}
        {steps.map((step) => (
          <RunRow
            key={step.id}
            title={step.label}
            mode={step.mode}
            action={step.action}
            status={step.status}
            focused={focusedStepId === step.id}
            onFocus={() => onFocusStep(step.id)}
            onRemove={() => onToggleStep(step.id)}
            label={label}
          />
        ))}
        {count === 0 ? (
          <p className="text-tech-main/55 px-2 py-2 font-mono text-xs">
            {label("idle", "Choose an action")}
          </p>
        ) : null}
      </div>
    </section>
  )
})

function RunRow({
  title,
  mode,
  action,
  live = false,
  status,
  focused,
  onFocus,
  onRemove,
  label,
}: {
  title: string
  mode: PlayMode
  action: string | null
  live?: boolean
  status: "loading" | "ready" | "failed"
  focused: boolean
  onFocus: () => void
  onRemove?: () => void
  label: Label
}) {
  return (
    <div
      className={cn(
        "border-tech-line flex min-w-0 items-center border-b",
        focused && "bg-tech-signal/[0.06]",
      )}>
      <button
        type="button"
        onClick={onFocus}
        aria-current={focused ? "true" : undefined}
        title={title}
        className="hover:bg-accent/60 flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left">
        <span
          className={cn(
            "text-tech-main-dark truncate font-mono text-xs",
            status === "failed" && "text-destructive",
          )}>
          {title}
        </span>
        <Badge variant={live ? "signal" : "neutral"}>
          {live ? label("stack.live", "Live") : mode}
        </Badge>
        {action === null ? null : <Badge variant="outline">{action}</Badge>}
      </button>
      {onRemove ? (
        <IconButton
          className="mr-0.5 size-6 shrink-0"
          label={label("stack.remove", "Remove step")}
          onClick={onRemove}>
          <X aria-hidden />
        </IconButton>
      ) : null}
    </div>
  )
}

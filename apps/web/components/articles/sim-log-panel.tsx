"use client"

import type { Pos, Step, TraceViewFrame, TraceViewNode } from "@gtmc/microtiming/wire"
import { Copy, MousePointerClick } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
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
  eventKey,
  kindOf,
  LOG_KIND_COLORS,
  type LogFilter,
  type LogKind,
  type LogLine,
} from "@/lib/ponder/sim/log"

export interface SimLogPanelProps {
  /** Rendered above the toolbar: playback navigation for the sidebar. */
  nav: ReactNode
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

const ROW_HEIGHT = 24
const OVERSCAN = 8
const HISTORY_LIMIT = 64
const EARLIER = "__earlier__"

const KINDS = [
  ["tick", "tick"],
  ["blockEvent", "block event"],
  ["nc", "NC"],
  ["pp", "PP"],
  ["write", "write"],
] as const satisfies ReadonlyArray<readonly [LogKind, string]>

function positionsOf(node: TraceViewNode, into: Map<string, Pos>): void {
  const pos = node.block?.pos
  if (pos) into.set(`${pos[0]},${pos[1]},${pos[2]}`, pos)
  for (const child of node.children) positionsOf(child, into)
}

function rowPositions(node: TraceViewNode): Pos[] {
  const positions = new Map<string, Pos>()
  positionsOf(node, positions)
  return [...positions.values()]
}

function KindDot({ color, title }: { color: string; title?: string }): ReactNode {
  return (
    <span
      aria-hidden={title === undefined}
      title={title}
      className="ring-tech-bg/80 size-2 shrink-0 rounded-full ring-1"
      style={{ backgroundColor: color }}
    />
  )
}

/** The styled content of one row; `line.text` stays the copyable plain form. */
function LineContent({
  line,
  tickLabel,
  kindLabel,
  ineffectiveLabel,
}: {
  line: LogLine["line"]
  tickLabel: string
  kindLabel: (kind: LogKind) => string
  ineffectiveLabel: string
}): ReactNode {
  if (line.kind === "tick") {
    const entry = line.entry.trim()
    return (
      <>
        <span className="bg-tech-main-dark text-tech-bg rounded-[3px] px-1.5 font-sans text-[11px] leading-4 font-semibold tracking-wide">
          {tickLabel} {line.tick}
        </span>
        {entry ? (
          <span className="text-tech-signal flex items-center gap-1 font-sans font-medium">
            <MousePointerClick aria-hidden className="size-3.5" />
            {entry}
          </span>
        ) : null}
      </>
    )
  }

  const { node } = line
  const closing = line.kind === "closing"
  const kind = kindOf(node.key)
  return (
    <>
      <span className="text-tech-main/35">{line.lead}</span>
      {closing ? null : kind ? (
        <KindDot color={LOG_KIND_COLORS[kind]} title={kindLabel(kind)} />
      ) : (
        <KindDot color="var(--color-tech-accent)" />
      )}
      {line.label === null ? null : (
        <span className="bg-tech-accent/45 text-tech-main-dark rounded-[3px] px-1 font-medium">
          {line.label}
        </span>
      )}
      <span
        className={cn(
          closing
            ? "text-tech-main/55 italic"
            : node.failure
              ? "text-ansi-red font-medium"
              : node.effective
                ? "text-tech-main-dark"
                : "text-tech-main/60",
          !closing && line.lead === "" && "font-semibold",
        )}>
        {line.body}
      </span>
      {node.effective ? null : (
        <span className="border-tech-line text-tech-main/60 rounded-[3px] border px-1 font-sans text-[10px] leading-3.5">
          {ineffectiveLabel}
        </span>
      )}
    </>
  )
}

const TOGGLE_CLASS =
  "border-tech-line text-tech-main aria-pressed:bg-tech-signal aria-pressed:text-tech-signal-ink border px-1.5 py-0.5 font-mono text-[11px] leading-4"

export const SimLogPanel = memo(function SimLogPanel({
  nav,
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
  const current = currentLineIndex(lines, stepIndex)

  const indexByEvent = useMemo(() => {
    const index = new Map<string, number>()
    for (const [at, { line }] of lines.entries()) {
      if (line.kind === "closing") continue
      for (const id of line.kind === "tick" ? line.eventIds : line.node.eventIds) {
        const key = eventKey(id)
        if (!index.has(key)) index.set(key, at)
      }
    }
    return index
  }, [lines])

  const scrollerRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState({ top: 0, height: 320 })

  useEffect(() => {
    const element = scrollerRef.current
    if (!element) return
    const update = () => {
      setViewport((previous) =>
        previous.top === element.scrollTop && previous.height === element.clientHeight
          ? previous
          : { top: element.scrollTop, height: element.clientHeight },
      )
    }
    update()
    element.addEventListener("scroll", update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      element.removeEventListener("scroll", update)
      observer.disconnect()
    }
  }, [])

  const hoverFrame = useRef<number | null>(null)
  const hoverPending = useRef<readonly Pos[] | null>(null)
  const onHoverRef = useRef(onHover)
  useEffect(() => {
    onHoverRef.current = onHover
  }, [onHover])

  const sendHover = useCallback((positions: readonly Pos[]) => {
    hoverPending.current = positions
    if (hoverFrame.current !== null) return
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = null
      const pending = hoverPending.current
      hoverPending.current = null
      if (pending) onHoverRef.current(pending)
    })
  }, [])

  useEffect(
    () => () => {
      if (hoverFrame.current !== null) cancelAnimationFrame(hoverFrame.current)
      hoverFrame.current = null
      onHoverRef.current([])
    },
    [],
  )

  const scrollToLine = useCallback((index: number) => {
    const element = scrollerRef.current
    if (!element) return
    const top = index * ROW_HEIGHT
    if (top < element.scrollTop || top + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = Math.max(0, top - element.clientHeight / 3)
    }
  }, [])

  useEffect(() => {
    if (following && current >= 0) scrollToLine(current)
  }, [current, following, scrollToLine, viewport.height])

  const setDetail = (detail: LogFilter["detail"]) => onFilterChange({ ...filter, detail })
  const setKind = (kind: LogKind, checked: boolean) =>
    onFilterChange({ ...filter, kinds: { ...filter.kinds, [kind]: checked } })

  const visibleHistory =
    history.length > HISTORY_LIMIT ? history.slice(history.length - HISTORY_LIMIT) : history
  const earlierCount = history.length - visibleHistory.length
  const activeEarlier =
    earlierCount > 0 && !visibleHistory.some((run) => run.id === activeHistoryId)
  const activeLabel = history.find((run) => run.id === activeHistoryId)?.label ?? activeHistoryId

  const start = Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(
    lines.length,
    Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + OVERSCAN,
  )
  const mounted = lines.slice(start, end)

  return (
    <section className="flex h-full min-h-0 w-full min-w-0 flex-col">
      {nav}
      <header className="border-tech-line space-y-1.5 border-b px-2 py-1.5">
        <div className="flex items-center gap-1.5">
          <fieldset
            className="m-0 flex shrink-0 items-center border-0 p-0"
            aria-label={label("detail.label", "detail")}>
            {(["compact", "full"] as const).map((detail, index) => (
              <button
                key={detail}
                type="button"
                aria-pressed={filter.detail === detail}
                className={`${TOGGLE_CLASS} ${index > 0 ? "border-l-0" : ""}`}
                onClick={() => setDetail(detail)}>
                {label(`detail.${detail}`, detail)}
              </button>
            ))}
          </fieldset>
          {history.length > 0 ? (
            <Select value={activeHistoryId} onValueChange={onSelectHistory}>
              <SelectTrigger size="sm" className="h-6 min-w-0 flex-1 font-mono text-xs">
                <SelectValue placeholder={label("history", "run history")} />
              </SelectTrigger>
              <SelectContent container={portal}>
                {earlierCount > 0 ? (
                  <SelectItem value={EARLIER} disabled>
                    {label("earlier", "earlier runs")} ({earlierCount})
                  </SelectItem>
                ) : null}
                {activeEarlier ? (
                  <SelectItem value={activeHistoryId}>{activeLabel}</SelectItem>
                ) : null}
                {visibleHistory.map((run) => (
                  <SelectItem key={run.id} value={run.id}>
                    {run.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="flex-1" />
          )}
          <IconButton className="size-6" label={label("copy", "copy as text")} onClick={onCopy}>
            <Copy aria-hidden />
          </IconButton>
        </div>

        <div className="flex flex-wrap gap-1">
          {KINDS.map(([kind, fallback]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={filter.kinds[kind]}
              className={cn(TOGGLE_CLASS, "flex items-center gap-1")}
              onClick={() => setKind(kind, !filter.kinds[kind])}>
              <KindDot color={LOG_KIND_COLORS[kind]} />
              {label(`kinds.${kind}`, fallback)}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={filter.effective}
            className={TOGGLE_CLASS}
            onClick={() => onFilterChange({ ...filter, effective: !filter.effective })}>
            {label("showIneffective", "show ineffective")}
          </button>
        </div>
      </header>

      <div
        ref={scrollerRef}
        className="relative h-[min(24rem,50vh)] overflow-auto overscroll-contain @2xl:h-auto @2xl:min-h-0 @2xl:flex-1"
        onMouseLeave={() => sendHover([])}>
        {loading ? (
          <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
            {label("loading", "loading events…")}
          </p>
        ) : frames === null ? null : lines.length === 0 ? (
          <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
            {label("empty", "no matching events")}
          </p>
        ) : (
          <div className="relative" style={{ height: lines.length * ROW_HEIGHT }}>
            {mounted.map((entry, offset) => {
              const index = start + offset
              const { line, step } = entry
              const node = line.kind === "tick" ? null : line.node
              const origin =
                line.kind === "node" && "origin" in line.node.params
                  ? line.node.params.origin
                  : null
              const originIndex =
                origin && origin !== "checkpoint" && origin[0] < line.tick
                  ? indexByEvent.get(eventKey(origin))
                  : undefined
              const isTick = line.kind === "tick"
              const content = (
                <LineContent
                  line={line}
                  tickLabel={label("controls.tick", "Tick")}
                  kindLabel={(kind) => label(`kinds.${kind}`, kind)}
                  ineffectiveLabel={label("ineffective", "ineffective")}
                />
              )
              return (
                <div
                  key={index}
                  className={cn(
                    "text-tech-main absolute left-0 flex w-max min-w-full items-center gap-1 px-2 font-mono text-xs whitespace-pre",
                    isTick && "bg-tech-main/[0.06] border-tech-line/70 border-t",
                    node?.failure && "bg-ansi-red/[0.07]",
                    index === current
                      ? "bg-tech-signal/10 shadow-[inset_3px_0_0_var(--color-tech-signal)]"
                      : "hover:bg-tech-line/30",
                    step !== null && step > stepIndex && "opacity-40",
                  )}
                  style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                  onMouseEnter={node ? () => sendHover(rowPositions(node)) : undefined}
                  onMouseLeave={node ? () => sendHover([]) : undefined}>
                  {selectable ? (
                    <button
                      type="button"
                      className="flex h-full flex-1 cursor-pointer items-center gap-1.5 text-left"
                      aria-current={index === current || undefined}
                      onClick={() => onSelectLine(entry)}>
                      {content}
                    </button>
                  ) : (
                    <span className="flex flex-1 items-center gap-1.5">{content}</span>
                  )}
                  {originIndex !== undefined ? (
                    <button
                      type="button"
                      className="text-tech-signal hover:bg-tech-signal/10 shrink-0 rounded-[3px] px-1"
                      aria-label={label("jumpToParent", "jump to the parent event")}
                      onClick={() => scrollToLine(originIndex)}>
                      ↩
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
})

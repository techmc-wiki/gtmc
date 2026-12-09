"use client"

import type { Pos, Step, TraceViewFrame, TraceViewNode } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Checkbox } from "@/components/ui/shadcn/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select"
import {
  buildLogLines,
  currentLineIndex,
  eventKey,
  type LogFilter,
  type LogKind,
  type LogLine,
} from "@/lib/ponder/sim/log"

export interface SimLogPanelProps {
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
  loading: boolean
  lang: "zh" | "en"
}

const ROW_HEIGHT = 22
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

export const SimLogPanel = memo(function SimLogPanel({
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
    <section className="border-tech-line bg-surface-overlay flex w-full min-w-0 flex-col border">
      <header className="border-tech-line flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-2 py-1.5 font-mono text-xs">
        <fieldset
          className="m-0 flex min-w-0 items-center gap-1 border-0 p-0"
          aria-label={label("detail.label", "detail")}>
          {(["compact", "full"] as const).map((detail) => (
            <Button
              key={detail}
              type="button"
              size="sm"
              variant={filter.detail === detail ? "default" : "outline"}
              aria-pressed={filter.detail === detail}
              className="h-6 px-2 font-mono text-xs"
              onClick={() => setDetail(detail)}>
              {label(`detail.${detail}`, detail)}
            </Button>
          ))}
        </fieldset>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {KINDS.map(([kind, fallback]) => (
            <label key={kind} className="inline-flex items-center gap-1">
              <Checkbox
                checked={filter.kinds[kind]}
                onCheckedChange={(checked) => setKind(kind, checked === true)}
                aria-label={label(`kinds.${kind}`, fallback)}
              />
              <span>{label(`kinds.${kind}`, fallback)}</span>
            </label>
          ))}
          <label className="inline-flex items-center gap-1">
            <Checkbox
              checked={filter.effective}
              onCheckedChange={(checked) =>
                onFilterChange({ ...filter, effective: checked === true })
              }
              aria-label={label("showIneffective", "show ineffective")}
            />
            <span>{label("showIneffective", "show ineffective")}</span>
          </label>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {history.length > 0 ? (
            <Select value={activeHistoryId} onValueChange={onSelectHistory}>
              <SelectTrigger size="sm" className="h-6 min-w-32 font-mono text-xs">
                <SelectValue placeholder={label("history", "run history")} />
              </SelectTrigger>
              <SelectContent>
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
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 px-2 font-mono text-xs"
            onClick={onCopy}>
            {label("copy", "copy as text")}
          </Button>
        </div>
      </header>

      <div
        ref={scrollerRef}
        className="relative h-[min(28rem,60vh)] overflow-auto overscroll-contain"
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
              return (
                <div
                  key={index}
                  className={`text-tech-main absolute left-0 flex w-max min-w-full items-center gap-1 px-2 font-mono text-xs whitespace-pre ${
                    index === current ? "bg-tech-line/40" : "hover:bg-tech-line/20"
                  } ${step !== null && step > stepIndex ? "opacity-50" : ""}`}
                  style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                  onMouseEnter={node ? () => sendHover(rowPositions(node)) : undefined}
                  onMouseLeave={node ? () => sendHover([]) : undefined}>
                  {selectable ? (
                    <button
                      type="button"
                      className="h-full flex-1 cursor-pointer text-left"
                      aria-current={index === current || undefined}
                      onClick={() => onSelectLine(entry)}>
                      {line.text}
                    </button>
                  ) : (
                    <span>{line.text}</span>
                  )}
                  {originIndex !== undefined ? (
                    <button
                      type="button"
                      className="text-tech-signal shrink-0"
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

"use client"

import {
  renderNode,
  type Pos,
  type Step,
  type TraceViewFrame,
  type TraceViewNode,
} from "@gtmc/microtiming/wire"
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
import { buildLogRows, type LogFilter, type LogKind, type LogRow } from "@/lib/ponder/sim/log"

export interface SimLogPanelProps {
  frames: readonly TraceViewFrame[] | null
  steps: readonly Step[] | null
  stepIndex: number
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

const KIND_FALLBACK: Record<LogKind, string> = {
  tick: "tick",
  blockEvent: "block event",
  nc: "NC",
  pp: "PP",
  write: "write",
}

type Item = { kind: "tick"; key: string; tick: number } | { kind: "row"; key: string; row: LogRow }

function positionsOf(node: TraceViewNode, into: Map<string, Pos>): void {
  const pos = node.block?.pos
  if (pos) into.set(`${pos[0]},${pos[1]},${pos[2]}`, pos)
  for (const child of node.children) positionsOf(child, into)
}

function rowPositions(row: LogRow): Pos[] {
  const positions = new Map<string, Pos>()
  positionsOf(row.node, positions)
  return [...positions.values()]
}

export const SimLogPanel = memo(function SimLogPanel({
  frames,
  steps,
  stepIndex,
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

  const rows = useMemo(
    () => (frames ? buildLogRows(frames, stepIndex, filter, steps ?? []) : []),
    [frames, steps, stepIndex, filter],
  )

  const items = useMemo(() => {
    const list: Item[] = []
    let tick: number | null = null
    for (const row of rows) {
      const next: number | null = row.node.eventIds[0]?.[0] ?? tick
      if (next !== null && next !== tick) {
        list.push({ kind: "tick", key: `tick:${next}`, tick: next })
        tick = next
      }
      list.push({ kind: "row", key: row.id, row })
    }
    return list
  }, [rows])

  const indexById = useMemo(() => {
    const index = new Map<string, number>()
    items.forEach((item, at) => {
      if (item.kind === "row") index.set(item.row.id, at)
    })
    return index
  }, [items])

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

  const scrollToId = useCallback(
    (id: string) => {
      const index = indexById.get(id)
      const element = scrollerRef.current
      if (index === undefined || !element) return
      const top = index * ROW_HEIGHT
      if (top < element.scrollTop || top > element.scrollTop + element.clientHeight - ROW_HEIGHT) {
        element.scrollTop = Math.max(0, top - element.clientHeight / 3)
      }
    },
    [indexById],
  )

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
    items.length,
    Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + OVERSCAN,
  )
  const mounted = items.slice(start, end)

  return (
    <section className="border-tech-line bg-surface-overlay flex h-full min-h-0 w-full flex-col border">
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
          {(Object.keys(KIND_FALLBACK) as LogKind[]).map((kind) => (
            <label key={kind} className="inline-flex items-center gap-1">
              <Checkbox
                checked={filter.kinds[kind]}
                onCheckedChange={(checked) => setKind(kind, checked === true)}
                aria-label={label(`kinds.${kind}`, KIND_FALLBACK[kind])}
              />
              <span>{label(`kinds.${kind}`, KIND_FALLBACK[kind])}</span>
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
        className="relative min-h-0 flex-1 overflow-y-auto"
        onMouseLeave={() => sendHover([])}>
        {loading ? (
          <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
            {label("loading", "loading events…")}
          </p>
        ) : frames === null ? null : items.length === 0 ? (
          <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
            {label("empty", "no matching events")}
          </p>
        ) : (
          <div className="relative w-full" style={{ height: items.length * ROW_HEIGHT }}>
            {mounted.map((item, offset) => {
              const top = (start + offset) * ROW_HEIGHT
              if (item.kind === "tick") {
                return (
                  <div
                    key={item.key}
                    className="text-tech-main-dark absolute inset-x-0 flex items-center px-2 font-mono text-xs font-semibold"
                    style={{ top, height: ROW_HEIGHT }}>
                    {label("tickHeader", "tick")} {item.tick}
                  </div>
                )
              }

              const { row } = item
              const failure = row.node.failure === true || row.node.containsFailure === true
              return (
                <div
                  key={item.key}
                  className={`hover:bg-tech-line/20 absolute inset-x-0 flex items-center gap-1 pr-2 font-mono text-xs ${
                    row.summary ? "text-tech-main/50" : "text-tech-main"
                  }`}
                  style={{ top, height: ROW_HEIGHT, paddingLeft: 8 + row.depth * 12 }}
                  onMouseEnter={() => sendHover(rowPositions(row))}
                  onMouseLeave={() => sendHover([])}>
                  {row.summary ? <span aria-hidden>…</span> : null}
                  {failure ? (
                    <span className="text-destructive" aria-label={label("failure", "failure")}>
                      !
                    </span>
                  ) : null}
                  {row.continuationOf ? (
                    <button
                      type="button"
                      className="text-tech-signal shrink-0"
                      aria-label={label("jumpToParent", "jump to the parent event")}
                      onClick={() => scrollToId(row.continuationOf!)}>
                      ↩
                    </button>
                  ) : null}
                  <span className="min-w-0 truncate">
                    {renderNode(row.node, {
                      lang,
                      style: "tree",
                      mode: "full",
                      indexedLabels: false,
                    })}
                  </span>
                  {row.continuedAt ? (
                    <button
                      type="button"
                      className="text-tech-signal ml-auto shrink-0"
                      aria-label={label("jumpToContinuation", "jump to the later event")}
                      onClick={() => scrollToId(row.continuedAt!)}>
                      ↓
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

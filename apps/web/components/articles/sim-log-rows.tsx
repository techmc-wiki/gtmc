"use client"

import type { PlayMode } from "@gtmc/microtiming/ponder"
import type { Pos, TraceViewNode } from "@gtmc/microtiming/wire"
import { ChevronDown, Crosshair, MousePointerClick, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Badge } from "@/components/ui/shadcn/badge"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/shadcn/collapsible"
import { cn } from "@/lib/cn"
import {
  buildLogLines,
  currentLineIndex,
  eventKey,
  kindOf,
  LOG_KIND_COLORS,
  type LogFilter,
  type LogLine,
} from "@/lib/ponder/sim/log"
import type { RunData } from "@/lib/ponder/sim/playback"

const ROW_HEIGHT = 24
const OVERSCAN = 8

export function KindDot({ color, title }: { color: string; title?: string }): ReactNode {
  return (
    <span
      aria-hidden={title === undefined}
      title={title}
      className="ring-tech-bg/80 size-2 shrink-0 rounded-full ring-1"
      style={{ backgroundColor: color }}
    />
  )
}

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

/** The styled content of one row; `line.text` stays the copyable plain form. */
function LineContent({
  line,
  tickLabel,
  ineffectiveLabel,
}: {
  line: LogLine["line"]
  tickLabel: string
  ineffectiveLabel: string
}): ReactNode {
  if (line.kind === "tick") {
    const entry = line.entry.trim()
    return (
      <>
        <span className="text-tech-main-dark font-sans text-xs font-semibold tabular-nums">
          {tickLabel} {line.tick}
        </span>
        {entry ? (
          <span className="text-tech-main/75 flex items-center gap-1 font-sans text-xs">
            <MousePointerClick aria-hidden className="size-3.5" />
            {entry}
          </span>
        ) : null}
      </>
    )
  }

  const closing = line.kind === "closing"
  const { node } = line
  return (
    <>
      {line.label === null ? null : <span className="text-tech-main/55">{line.label}</span>}
      <span
        className={cn(
          closing
            ? "text-tech-main/50"
            : node.failure
              ? "text-ansi-red font-medium"
              : node.effective
                ? "text-tech-main-dark"
                : "text-tech-main/55",
        )}>
        {closing ? line.body.replace(/^\*+\s*/, "").replace(/\s*\*+$/, "") : line.body}
      </span>
      {node.effective ? null : (
        <span className="text-tech-main/45 font-sans text-xs">{ineffectiveLabel}</span>
      )}
    </>
  )
}

export function TraceRows({
  lines,
  current,
  stepIndex,
  selectable,
  following,
  loading,
  hasFrames,
  onSelectLine,
  onHover,
  label,
  className,
}: {
  lines: readonly LogLine[]
  current: number
  stepIndex: number
  selectable: boolean
  following: boolean
  loading: boolean
  hasFrames: boolean
  onSelectLine: (line: LogLine) => void
  onHover: (positions: readonly Pos[]) => void
  label: (key: string, fallback: string) => string
  className?: string
}) {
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

  const start = Math.max(0, Math.floor(viewport.top / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(
    lines.length,
    Math.ceil((viewport.top + viewport.height) / ROW_HEIGHT) + OVERSCAN,
  )
  const mounted = lines.slice(start, end)

  return (
    <div
      ref={scrollerRef}
      className={
        className === undefined
          ? "relative h-[min(24rem,50vh)] overflow-auto overscroll-contain @2xl:h-auto @2xl:min-h-0 @2xl:flex-1"
          : cn("relative overflow-auto overscroll-contain", className)
      }
      onMouseLeave={() => sendHover([])}>
      {loading ? (
        <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
          {label("loading", "loading events…")}
        </p>
      ) : !hasFrames ? (
        <p className="text-tech-main/55 px-2 py-3 font-mono text-xs">
          {label("idle", "Choose an action")}
        </p>
      ) : lines.length === 0 ? (
        <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
          {label("empty", "no matching events")}
        </p>
      ) : (
        <div className="relative" style={{ height: lines.length * ROW_HEIGHT }}>
          {mounted.map((entry, offset) => {
            const index = start + offset
            const { line, step } = entry
            const node = line.kind === "tick" ? null : line.node
            const kind = node === null ? null : kindOf(node.key)
            const origin =
              line.kind === "node" && "origin" in line.node.params ? line.node.params.origin : null
            const originIndex =
              origin && origin !== "checkpoint" && origin[0] < line.tick
                ? indexByEvent.get(eventKey(origin))
                : undefined
            const isTick = line.kind === "tick"
            const body = (
              <>
                {line.kind !== "node" ? null : kind ? (
                  <KindDot color={LOG_KIND_COLORS[kind]} title={label(`kinds.${kind}`, kind)} />
                ) : (
                  <KindDot color="var(--color-tech-accent)" />
                )}
                <LineContent
                  line={line}
                  tickLabel={label("controls.tick", "Tick")}
                  ineffectiveLabel={label("ineffective", "ineffective")}
                />
              </>
            )
            return (
              <div
                key={index}
                className={cn(
                  "text-tech-main absolute left-0 flex w-max min-w-full items-center gap-1.5 pr-2 font-mono text-xs whitespace-pre",
                  isTick && "bg-tech-main/[0.05] border-tech-line/60 border-t",
                  node?.failure && "bg-ansi-red/[0.07]",
                  index === current
                    ? "bg-tech-signal/10 shadow-[inset_3px_0_0_var(--color-tech-signal)]"
                    : "hover:bg-tech-line/30",
                  step !== null && step > stepIndex && "opacity-40",
                )}
                style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT, paddingLeft: 8 }}
                onMouseEnter={node ? () => sendHover(rowPositions(node)) : undefined}
                onMouseLeave={node ? () => sendHover([]) : undefined}>
                {line.kind === "tick" ? null : (
                  <span
                    aria-hidden="true"
                    className="text-tech-main/25 shrink-0 font-mono whitespace-pre">
                    {line.lead}
                  </span>
                )}
                {line.kind === "closing" ? (
                  <>
                    <span aria-hidden="true" className="w-4 shrink-0" />
                    <span
                      aria-hidden="true"
                      className="border-tech-line/80 w-3 shrink-0 border-t"
                    />
                  </>
                ) : null}
                {selectable ? (
                  <button
                    type="button"
                    className="flex h-full flex-1 cursor-pointer items-center gap-1.5 text-left"
                    aria-current={index === current || undefined}
                    onClick={() => onSelectLine(entry)}>
                    {body}
                  </button>
                ) : (
                  <span className="flex flex-1 items-center gap-1.5">{body}</span>
                )}
                {originIndex === undefined ? null : (
                  <button
                    type="button"
                    className="text-tech-signal hover:bg-tech-signal/10 shrink-0 rounded-[3px] px-1"
                    aria-label={label("jumpToParent", "jump to the parent event")}
                    onClick={() => scrollToLine(originIndex)}>
                    ↩
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export interface TraceStepProps {
  readonly step: {
    readonly id: string
    readonly title: string
    readonly mode: PlayMode
    readonly action: string | null
    readonly live: boolean
    readonly run: RunData | null
    readonly stepIndex: number
    readonly selectable: boolean
    readonly following: boolean
    readonly status: "loading" | "ready" | "failed"
    readonly error: string | null
    readonly focused: boolean
  }
  readonly filter: LogFilter
  readonly lang: "zh" | "en"
  readonly onFocus?: () => void
  readonly onRemove?: () => void
  readonly onSelectLine: (line: LogLine) => void
  readonly onHover: (positions: readonly Pos[]) => void
  readonly label: (key: string, fallback: string) => string
}

/** One pinned run in the trace stack: a collapsible header over its rows. */
export function TraceStep({
  step,
  filter,
  lang,
  onFocus,
  onRemove,
  onSelectLine,
  onHover,
  label,
}: TraceStepProps): ReactNode {
  const lines = useMemo(
    () => (step.run ? buildLogLines(step.run.view, step.run.steps, filter, lang) : []),
    [step.run, filter, lang],
  )
  const current = useMemo(() => currentLineIndex(lines, step.stepIndex), [lines, step.stepIndex])

  return (
    <Collapsible
      defaultOpen
      className={cn("border-tech-line border-b", step.focused && "bg-tech-signal/[0.06]")}>
      <div className="flex items-center gap-1">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left">
          <ChevronDown className="text-tech-main/50 size-3.5 shrink-0 transition-transform group-data-[state=closed]:-rotate-90" />
          <span className="text-tech-main-dark truncate font-mono text-xs">{step.title}</span>
          <Badge variant={step.live ? "signal" : "neutral"}>
            {step.live ? label("stack.live", "Live") : step.mode}
          </Badge>
          {step.action === null ? null : <Badge variant="outline">{step.action}</Badge>}
        </CollapsibleTrigger>
        {onFocus ? (
          <IconButton
            label={label("stack.focus", "Focus input")}
            aria-pressed={step.focused}
            onClick={onFocus}
            className="size-6">
            <Crosshair aria-hidden />
          </IconButton>
        ) : null}
        {onRemove ? (
          <IconButton
            label={label("stack.remove", "Remove step")}
            onClick={onRemove}
            className="size-6">
            <X aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <CollapsibleContent>
        {step.status === "loading" ? (
          <p className="text-tech-main/60 px-2 py-3 font-mono text-xs">
            {label("loading", "Loading events…")}
          </p>
        ) : step.status === "failed" ? (
          <p className="text-destructive px-2 py-3 font-mono text-xs whitespace-pre-wrap">
            {step.error}
          </p>
        ) : step.run ? (
          <TraceRows
            className="max-h-64"
            lines={lines}
            current={current}
            stepIndex={step.stepIndex}
            selectable={step.selectable}
            following={step.following}
            loading={false}
            hasFrames
            onSelectLine={onSelectLine}
            onHover={onHover}
            label={label}
          />
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

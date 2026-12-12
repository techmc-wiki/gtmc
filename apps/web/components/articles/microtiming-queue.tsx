"use client"

import {
  blockLabel,
  type Manifest,
  type Pos,
  type QueueAdd,
  type QueuedBlockEvent,
  type QueuedTick,
  type QueueRef,
  type QueueState,
  traceBlockName,
} from "@gtmc/microtiming/wire"
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/cn"
import { LOG_KIND_COLORS } from "@/lib/microtiming/log"

import { KindDot } from "./microtiming-log-rows"

/** The queues at the player's cursor. */
export interface QueueView {
  state: QueueState
  /** Game tick the cursor stands on. */
  tick: number
  /** Step the state was taken after; -1 before any step. */
  stepIndex: number
  /** First step of the current frame; registrations from here to `stepIndex` are new. */
  fromStep: number
  /** Rows jump to their steps only while the run is walkable. */
  selectable: boolean
}

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string
type QueueLabels = Pick<Manifest, "placementOffset" | "blockIndexes">
type Item = QueuedTick | QueuedBlockEvent
type Status = Item["status"]

const QUEUE_COLOR: Record<QueueRef["queue"], string> = {
  tick: LOG_KIND_COLORS.tick,
  blockEvent: LOG_KIND_COLORS.blockEvent,
}
const QUEUE_LETTER: Record<QueueRef["queue"], string> = { tick: "T", blockEvent: "E" }

const STATUS_PILL: Record<Status, string> = {
  waiting: "border-tech-line text-tech-main/75",
  collected: "border-tech-main/40 text-tech-main-dark",
  running: "border-tech-signal bg-tech-signal text-tech-signal-ink",
  done: "border-transparent text-tech-main/55",
  skipped: "border-transparent text-tech-main/55 line-through",
  cut: "border-transparent text-tech-main/55 line-through",
  failed: "border-ansi-red/50 text-ansi-red",
}

const STATUS_FALLBACK: Record<Status, string> = {
  waiting: "Waiting",
  collected: "Collected",
  running: "Running",
  done: "Done",
  skipped: "Skipped",
  cut: "Cut",
  failed: "Failed",
}

const FINISHED: ReadonlySet<Status> = new Set(["done", "skipped", "cut", "failed"])

const refKey = (ref: QueueRef) => `${ref.queue}:${ref.order}`

/** `Observer#2` for an indexed block, else its name and blueprint position. */
function blockNameOf(block: string, pos: Pos, manifest: QueueLabels): string {
  const [ox, oy, oz] = manifest.placementOffset
  const index =
    manifest.blockIndexes[block]?.findIndex(
      (p) => p[0] === pos[0] - ox && p[1] === pos[1] - oy && p[2] === pos[2] - oz,
    ) ?? -1
  return index >= 0
    ? `${traceBlockName(block)}#${index + 1}`
    : blockLabel(block, pos, { placementOffset: manifest.placementOffset })
}

/** Groups items by the game tick they run in, keeping their order inside a group. */
function byRunTick<T extends Item>(items: readonly T[]): [number, T[]][] {
  const groups = new Map<number, T[]>()
  for (const item of items) {
    const group = groups.get(item.runTick)
    if (group) group.push(item)
    else groups.set(item.runTick, [item])
  }
  return [...groups].toSorted(([a], [b]) => a - b)
}

/** Shared by every row: what is linked, and how to talk to the player. */
interface RowContext {
  queue: QueueView
  manifest: QueueLabels
  items: ReadonlyMap<string, Item>
  linked: string | null
  setLinked: (key: string | null) => void
  onHover: (positions: readonly Pos[]) => void
  onSelectStep: (index: number) => void
  label: Translate
}

/** The `T4` / `E2` badge that names an item; hovering it lights every badge of the same item. */
function RefChip({ target, context }: { target: QueueRef; context: RowContext }) {
  const key = refKey(target)
  const entry = context.items.get(key)
  const color = QUEUE_COLOR[target.queue]
  return (
    <span
      title={context.label(
        target.queue === "tick" ? "queue.refTick" : "queue.refBlockEvent",
        target.queue === "tick" ? "Scheduled tick #{n}" : "Block event #{n}",
        { n: target.order },
      )}
      onPointerEnter={() => {
        context.setLinked(key)
        if (entry) context.onHover([entry.pos])
      }}
      onPointerLeave={() => {
        context.setLinked(null)
        context.onHover([])
      }}
      className={cn(
        "inline-flex shrink-0 items-center rounded-none border px-1 font-mono text-[0.6875rem] leading-4 font-semibold tabular-nums transition-shadow",
        context.linked === key && "ring-tech-signal ring-2",
      )}
      style={{
        color,
        borderColor: `color-mix(in oklab, ${color} 45%, transparent)`,
        backgroundColor: `color-mix(in oklab, ${color} 10%, transparent)`,
      }}>
      {QUEUE_LETTER[target.queue]}
      {target.order}
    </span>
  )
}

/** A badge plus the block name, when the item is still on the list. */
function ItemRef({ target, context }: { target: QueueRef; context: RowContext }) {
  const item = context.items.get(refKey(target))
  return (
    <>
      <RefChip target={target} context={context} />
      {item ? (
        <span className="text-tech-main-dark [overflow-wrap:anywhere]">
          {blockNameOf(item.block, item.pos, context.manifest)}
        </span>
      ) : null}
    </>
  )
}

/** Matches `--animate-queue-flash`. */
const FLASH_MS = 1800

/** Registered within the frame the player shows. */
function isFresh(queue: QueueView, step: number | null): boolean {
  return step !== null && step >= queue.fromStep && step <= queue.stepIndex
}

/**
 * True for `FLASH_MS` after a row mounts fresh, so the outline outlives a quick
 * autoplay step instead of vanishing with it.
 */
function useFlash(fresh: boolean): boolean {
  const [flash, setFlash] = useState(fresh)
  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(false), FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [flash])
  return flash
}

function flashColor(queue: QueueRef["queue"]): CSSProperties {
  return { "--queue-flash": QUEUE_COLOR[queue] } as CSSProperties
}

/** One registration made during the item's execution, drawn as a child of its stack frame. */
function AddRow({ add, last, context }: { add: QueueAdd; last: boolean; context: RowContext }) {
  const { label } = context
  const target = context.items.get(refKey(add))
  const duplicate = add.result === "duplicate"
  const flash = useFlash(isFresh(context.queue, add.step))
  return (
    <li className="animate-queue-in relative flex motion-reduce:animate-none">
      <span
        aria-hidden
        className={cn(
          "border-tech-line absolute top-0 left-0 w-3 border-l",
          last ? "h-3 rounded-bl-sm border-b" : "h-full",
        )}
      />
      {last ? null : (
        <span aria-hidden className="border-tech-line absolute top-3 left-0 w-3 border-b" />
      )}
      <button
        type="button"
        disabled={!context.queue.selectable}
        onClick={() => context.onSelectStep(add.step)}
        style={flashColor(add.queue)}
        className={cn(
          "ml-4 flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-none px-1 py-0.5 text-left text-xs",
          context.queue.selectable && "hover:bg-tech-accent/25 cursor-pointer",
          flash && "animate-queue-flash",
        )}>
        <span className={duplicate ? "text-tech-main/55" : "text-tech-main/80"}>
          {duplicate ? label("queue.duplicate", "Duplicate add") : label("queue.adds", "Adds")}
        </span>
        <ItemRef target={add} context={context} />
        {duplicate ? (
          <span className="text-tech-main/50">
            {label("queue.alreadyQueued", "already queued")}
          </span>
        ) : target ? (
          <span className="text-tech-main/60 tabular-nums">
            → {label("queue.atTick", "tick {tick}", { tick: target.runTick })}
          </span>
        ) : null}
      </button>
    </li>
  )
}

function QueueRow({
  item,
  self,
  rank,
  detail,
  duplicate,
  context,
}: {
  item: Item
  self: QueueRef
  rank: number
  detail: string
  duplicate: boolean
  context: RowContext
}) {
  const { queue, label } = context
  // A finished item jumps to where it ran; anything else to where it was registered.
  const target =
    item.executedAt !== null && item.executedAt !== queue.stepIndex
      ? item.executedAt
      : item.enqueuedAt
  const clickable = queue.selectable && target !== null
  const status = item.status
  const key = refKey(self)
  const finished = FINISHED.has(status)
  const flash = useFlash(isFresh(queue, item.enqueuedAt))
  return (
    <li
      className={cn(
        "animate-queue-in border-l-2 motion-reduce:animate-none",
        status === "running"
          ? "border-tech-signal bg-tech-signal/8"
          : status === "collected"
            ? "border-tech-main/35"
            : "border-transparent",
        (duplicate || context.linked === key) && "ring-tech-signal ring-1 ring-inset",
      )}>
      <button
        type="button"
        disabled={!clickable}
        onClick={target === null ? undefined : () => context.onSelectStep(target)}
        onPointerEnter={() => {
          context.setLinked(key)
          context.onHover([item.pos])
        }}
        onPointerLeave={() => {
          context.setLinked(null)
          context.onHover([])
        }}
        style={flashColor(self.queue)}
        className={cn(
          "flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2 py-1 text-left",
          clickable && "hover:bg-tech-accent/20 cursor-pointer",
          finished && "opacity-70",
          flash && "animate-queue-flash",
        )}>
        <span className="text-tech-main/50 w-4 shrink-0 text-right font-mono text-xs tabular-nums">
          {rank}
        </span>
        <RefChip target={self} context={context} />
        <span
          className={cn(
            "text-tech-main-dark min-w-0 flex-1 font-mono text-xs font-medium [overflow-wrap:anywhere]",
            (status === "skipped" || status === "cut") && "line-through",
          )}>
          {blockNameOf(item.block, item.pos, context.manifest)}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <span className="text-tech-main/60 font-sans text-[0.6875rem] tabular-nums">
            {detail}
          </span>
          <span
            className={cn(
              "rounded-full border px-1.5 font-sans text-[0.6875rem] leading-4",
              STATUS_PILL[status],
            )}>
            {label(`queue.status.${status}`, STATUS_FALLBACK[status])}
          </span>
        </span>
      </button>
      {item.adds.length > 0 ? (
        <ol className="pr-2 pb-1 pl-7.5">
          {item.adds.map((add, index) => (
            <AddRow
              key={`${add.step}`}
              add={add}
              last={index === item.adds.length - 1}
              context={context}
            />
          ))}
        </ol>
      ) : null}
    </li>
  )
}

function TickGroupHeader({ tick, context }: { tick: number; context: RowContext }) {
  const ahead = tick - context.queue.tick
  return (
    <div className="bg-surface-overlay/95 border-tech-line sticky top-0 z-10 flex items-baseline gap-2 border-y px-2 py-0.5 backdrop-blur-sm">
      <span className="text-tech-main-dark font-sans text-xs font-semibold tabular-nums">
        {context.label("stage.tick", "Tick {tick}", { tick })}
      </span>
      {ahead < 0 ? null : (
        <span
          className={cn(
            "font-sans text-[0.6875rem] tabular-nums",
            ahead === 0 ? "text-tech-signal font-medium" : "text-tech-main/55",
          )}>
          {ahead === 0
            ? context.label("queue.now", "this tick")
            : context.label("queue.ahead", "in {n} ticks", { n: ahead })}
        </span>
      )}
    </div>
  )
}

/** Matches `--animate-queue-out`. */
const QUEUE_OUT_MS = 500

/**
 * Finished items a forward tick step just dropped, kept for one exit animation.
 * A backward seek or a step within the same tick never animates anything out.
 */
function useDeparting<T extends Item>(items: readonly T[], tick: number) {
  const [departing, setDeparting] = useState<{ tick: number; items: T[] } | null>(null)
  const previous = useRef({ items, tick })
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    const before = previous.current
    previous.current = { items, tick }
    if (tick === before.tick) return
    window.clearTimeout(timer.current)
    const kept = new Set(items.map((item) => item.order))
    const gone =
      tick > before.tick
        ? before.items.filter((item) => FINISHED.has(item.status) && !kept.has(item.order))
        : []
    setDeparting(gone.length > 0 ? { tick: before.tick, items: gone } : null)
    if (gone.length > 0) timer.current = window.setTimeout(() => setDeparting(null), QUEUE_OUT_MS)
  }, [items, tick])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return departing
}

function QueueSection<T extends Item>({
  title,
  queueKind,
  items,
  detail,
  context,
}: {
  title: string
  queueKind: QueueRef["queue"]
  items: readonly T[]
  detail: (item: T) => string
  context: RowContext
}) {
  const duplicate = context.queue.state.duplicate
  const departing = useDeparting(items, context.queue.tick)
  const rows = (group: readonly T[]) => (
    <ol className="divide-tech-line/60 divide-y">
      {group.map((item, index) => {
        const self = { queue: queueKind, order: item.order }
        return (
          <QueueRow
            key={item.order}
            item={item}
            self={self}
            rank={index + 1}
            detail={detail(item)}
            duplicate={duplicate !== null && refKey(duplicate) === refKey(self)}
            context={context}
          />
        )
      })}
    </ol>
  )
  return (
    <section className="bg-surface-overlay flex min-w-0 flex-col">
      <h3 className="text-tech-main-dark flex items-center gap-1.5 px-2 pt-2 pb-1.5 font-sans text-xs font-semibold">
        <KindDot color={QUEUE_COLOR[queueKind]} />
        {title}
        <span className="text-tech-main/50 font-normal tabular-nums">{items.length}</span>
      </h3>
      <div className="max-h-80 overflow-y-auto pb-1">
        {departing ? (
          <div
            key={departing.tick}
            aria-hidden
            className="animate-queue-out pointer-events-none grid motion-reduce:hidden">
            <div className="min-h-0 overflow-hidden">
              <TickGroupHeader tick={departing.tick} context={context} />
              {rows(departing.items)}
            </div>
          </div>
        ) : null}
        {items.length === 0 ? (
          <p className="text-tech-main/50 px-2 pb-1 font-sans text-xs">
            {context.label("queue.empty", "Empty")}
          </p>
        ) : (
          byRunTick(items).map(([tick, group]) => (
            <div key={tick}>
              <TickGroupHeader tick={tick} context={context} />
              {rows(group)}
            </div>
          ))
        )}
      </div>
    </section>
  )
}

export function MicrotimingQueuePanel({
  queue,
  manifest,
  onHover,
  onSelectStep,
  label,
}: {
  queue: QueueView | null
  manifest: QueueLabels | null
  onHover: (positions: readonly Pos[]) => void
  onSelectStep: (index: number) => void
  label: Translate
}) {
  const [linked, setLinked] = useState<string | null>(null)
  const items = useMemo(() => {
    const map = new Map<string, Item>()
    if (!queue) return map
    for (const item of queue.state.ticks) {
      map.set(refKey({ queue: "tick", order: item.order }), item)
    }
    for (const item of queue.state.blockEvents) {
      map.set(refKey({ queue: "blockEvent", order: item.order }), item)
    }
    return map
  }, [queue])
  if (!queue || !manifest) return null
  const context: RowContext = {
    queue,
    manifest,
    items,
    linked,
    setLinked,
    onHover,
    onSelectStep,
    label,
  }
  return (
    // Columns while each fits 20rem, one column below that.
    <div className="bg-tech-line grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-px">
      <QueueSection
        title={label("queue.ticks", "Scheduled ticks")}
        queueKind="tick"
        items={queue.state.ticks}
        detail={(item) => label("queue.priorityValue", "priority {n}", { n: item.priority })}
        context={context}
      />
      <QueueSection
        title={label("queue.blockEvents", "Block events")}
        queueKind="blockEvent"
        items={queue.state.blockEvents}
        detail={(item) =>
          label("queue.typeData", "type {type} · data {data}", {
            type: item.eventType,
            data: item.data,
          })
        }
        context={context}
      />
    </div>
  )
}

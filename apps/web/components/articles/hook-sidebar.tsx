// Adapted from Rare UI. Copyright (c) 2026 Swami Malode. See components/ui/shadcn/RARE-UI-LICENSE.
"use client"

import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react"

import { ArticleLinkLabel } from "@/components/articles/article-link-label"
import { Link } from "@/i18n/navigation"
import { cn } from "@/lib/cn"

export type HookSidebarItem = {
  id: string
  label: string
  href?: string
  /** Nesting level, 0-based. Deeper rows indent to show hierarchy. */
  depth?: number
}

const ROW_PADDING_REM = 1
const DEPTH_STEP_REM = 1

const rowPadding = (depth: number) => (ROW_PADDING_REM + depth * DEPTH_STEP_REM) * 16

/** Vertical gap the rail leaves above a row so the elbow can sit on its own. */
const CORNER = 6
/** Width of the elbow arc, matching the upstream corner radius. */
const ELBOW_ARC = 12
const RAIL_HEIGHT = 7

/**
 * The dashed rail plus the elbow that hooks it into a row. `y` is the row's
 * vertical centre; the rail stops `CORNER` above it so the elbow closes the gap.
 */
function Rail({
  from = 0,
  y,
  depth = 0,
  className,
}: {
  from?: number
  y: number | null
  depth?: number
  className?: string
}) {
  // The arc is fixed; only the horizontal run grows to reach an indented row.
  const width = Math.max(ELBOW_ARC, rowPadding(depth) - 4)

  return (
    <span
      aria-hidden
      style={{ opacity: y === null ? 0 : 1 }}
      className={cn("reader-hook-rail pointer-events-none absolute inset-0", className)}>
      <span
        className="reader-hook-line absolute top-0 left-0.5 w-px"
        style={{
          height: Math.max(0, (y ?? 0) - CORNER - from),
          transform: `translateY(${from}px)`,
        }}
      />
      <svg
        width={width}
        height={RAIL_HEIGHT}
        viewBox={`0 0 ${width} ${RAIL_HEIGHT}`}
        fill="none"
        className="reader-hook-elbow absolute top-0 left-0.5"
        style={{ transform: `translateY(${(y ?? 0) - CORNER}px)` }}>
        <path d={`M0.5 0a6 6 0 0 0 6 6H${width}`} stroke="currentColor" strokeDasharray="2 2" />
      </svg>
    </span>
  )
}

/**
 * A chapter's rail starts below its header row, at the first child. Without
 * children the header is its own anchor.
 */
function chapterStart(items: HookSidebarItem[], tops: number[], index: number) {
  let root = index
  while (root > 0 && (items[root]?.depth ?? 0) > 0) root--
  if ((items[index]?.depth ?? 0) === 0) return tops[index] ?? 0
  return tops[root + 1] ?? tops[root] ?? 0
}

/**
 * Where the hover rail starts. A hover in a different chapter has no accent
 * rail under it, so that chapter roots its own rail. Otherwise it stays in the
 * active chapter: above the active row the accent rail already covers the
 * span, so only the elbow corner is drawn.
 */
function hoverRailFrom({
  hoverChapter,
  activeFrom,
  activeY,
  hoverY,
}: {
  hoverChapter: number
  activeFrom: number
  activeY: number | null
  hoverY: number | null
}) {
  if (hoverChapter >= 0 && hoverChapter !== activeFrom) return hoverChapter
  if (activeY !== null && hoverY !== null && hoverY <= activeY) {
    return Math.max(0, hoverY - CORNER)
  }
  return activeY ?? 0
}

/** Measures each row's top and centre within the list, and re-measures on resize. */
function useRowMetrics(
  items: HookSidebarItem[],
  rows: RefObject<(HTMLAnchorElement | HTMLDivElement | null)[]>,
  list: RefObject<HTMLDivElement | null>,
) {
  const [centers, setCenters] = useState<number[]>([])
  const [tops, setTops] = useState<number[]>([])

  useEffect(() => {
    const measure = () => {
      setCenters(
        items.map((_, index) => {
          const row = rows.current[index]
          return row ? row.offsetTop + row.offsetHeight / 2 : 0
        }),
      )
      setTops(
        items.map((_, index) => {
          const row = rows.current[index]
          return row ? row.offsetTop : 0
        }),
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (list.current) observer.observe(list.current)
    return () => observer.disconnect()
  }, [items, rows, list])

  return { centers, tops }
}

type HookSidebarRowProps = {
  item: HookSidebarItem
  active: boolean
  /** Opens a new chapter group below an earlier one. */
  groupStart: boolean
  rowRef: (element: HTMLAnchorElement | HTMLDivElement | null) => void
  onNavigate?: () => void
  onPointerEnter: () => void
  onFocus: () => void
  onBlur: () => void
}

function HookSidebarRow({
  item,
  active,
  groupStart,
  rowRef,
  onNavigate,
  onPointerEnter,
  onFocus,
  onBlur,
}: HookSidebarRowProps) {
  const depth = item.depth ?? 0
  const classNames = cn(
    "flex min-h-11 items-center py-1.5 text-sm leading-snug transition-colors hover:text-foreground focus-visible:outline-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] lg:min-h-8",
    groupStart && "mt-2",
    active ? "font-medium text-foreground" : "text-muted-foreground",
  )
  const style = { paddingLeft: `${rowPadding(depth)}px` }

  if (!item.href) {
    return (
      <div
        ref={rowRef}
        className={cn(classNames, "font-medium")}
        style={style}
        onPointerEnter={onPointerEnter}>
        {item.label}
      </div>
    )
  }

  return (
    <Link
      ref={rowRef}
      href={item.href}
      prefetch={false}
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      className={classNames}
      style={style}
      onPointerEnter={onPointerEnter}
      onFocus={onFocus}
      onBlur={onBlur}
      onNavigate={onNavigate}>
      <ArticleLinkLabel>{item.label}</ArticleLinkLabel>
    </Link>
  )
}

export function HookSidebar({
  items,
  value,
  onNavigate,
  className,
  ...props
}: ComponentProps<"nav"> & {
  items: HookSidebarItem[]
  value: number
  onNavigate?: () => void
}) {
  const nav = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const rows = useRef<(HTMLAnchorElement | HTMLDivElement | null)[]>([])
  const { centers, tops } = useRowMetrics(items, rows, list)
  const [hovered, setHovered] = useState<number | null>(null)
  const [pointerInside, setPointerInside] = useState(false)
  const [focusInside, setFocusInside] = useState(false)

  // Navigating swaps the active row out from under the pointer, which would
  // otherwise strand the previous hover. Clear it during render so the stale
  // rail never paints.
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    setHovered(null)
  }

  // Tracking pointer and focus natively keeps these listeners off the <nav>
  // element, which is not interactive.
  useEffect(() => {
    const element = nav.current
    if (!element) return
    const clear = (event: Event) => {
      const next = (event as FocusEvent).relatedTarget
      if (next && element.contains(next as Node)) return
      setPointerInside(false)
      setFocusInside(false)
      setHovered(null)
    }
    element.addEventListener("pointerleave", clear)
    element.addEventListener("focusout", clear)
    return () => {
      element.removeEventListener("pointerleave", clear)
      element.removeEventListener("focusout", clear)
    }
  }, [])

  const activeY = value < 0 ? null : (centers[value] ?? null)
  const hoverY = hovered === null ? null : (centers[hovered] ?? null)
  const activeDepth = value < 0 ? 0 : (items[value]?.depth ?? 0)
  const hoverDepth = hovered === null ? 0 : (items[hovered]?.depth ?? 0)

  // Each chapter owns its rail, so the persistent one is rooted at the active
  // chapter rather than at the top of the whole list.
  const activeFrom = chapterStart(items, tops, value)
  const hoverChapter = hovered === null ? -1 : chapterStart(items, tops, hovered)
  const hoverFrom = hoverRailFrom({ hoverChapter, activeFrom, activeY, hoverY })

  return (
    <nav
      data-slot="hook-sidebar"
      className={cn("relative flex flex-col", className)}
      ref={nav}
      {...props}>
      <div ref={list} className="relative flex flex-col">
        <Rail
          from={hoverFrom}
          y={(pointerInside || focusInside) && hovered !== value ? hoverY : null}
          depth={hoverDepth}
          className="text-foreground/30"
        />
        <Rail from={activeFrom} y={activeY} depth={activeDepth} className="text-info" />
        {items.map((item, index) => (
          <HookSidebarRow
            key={item.id}
            item={item}
            active={index === value}
            groupStart={index > 0 && (item.depth ?? 0) === 0}
            rowRef={(element) => {
              rows.current[index] = element
            }}
            onNavigate={onNavigate}
            onPointerEnter={() => {
              setPointerInside(true)
              setHovered(index)
            }}
            onFocus={() => {
              setFocusInside(true)
              setHovered(index)
            }}
            onBlur={() => setFocusInside(false)}
          />
        ))}
      </div>
    </nav>
  )
}

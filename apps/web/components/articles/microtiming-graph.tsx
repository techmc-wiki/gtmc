"use client"

import type { Sha } from "@gtmc/microtiming/wire"
import { Minus, Plus } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"
import { getMermaidConfig } from "@/lib/markdown/mermaid-config"
import { useTheme } from "@/lib/theme"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

interface MicrotimingGraphProps {
  /** A mermaid flowchart; an empty string hides the graph. */
  source: string
  /** Mermaid node id (`nN`) to the published node it draws. */
  nodeIds?: ReadonlyMap<string, Sha>
  /** Receives the node a click or Enter/Space on a drawn node selects. */
  onSelectNode?: (node: Sha) => void
  label: Translate
  className?: string
}

type RenderState = "loading" | "ready" | "error"

interface Size {
  width: number
  height: number
}

/** Position and zoom of the diagram layer, both relative to the cell's top-left corner. */
interface View {
  x: number
  y: number
  scale: number
}

/**
 * Mermaid pins `width: 100%` and an inline `max-width`, so a wide graph collapses into the
 * player's narrow cell and shrinks its labels unreadably. Give the svg its natural size; the
 * cell clips it and the layer pans and zooms it.
 */
function naturalSize(svg: string): string {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement
  const [, , width, height] = (root.getAttribute("viewBox") ?? "").split(/\s+/).map(Number)
  if (width > 0 && height > 0) {
    root.setAttribute("width", String(width))
    root.setAttribute("height", String(height))
  }
  root.removeAttribute("style")
  return new XMLSerializer().serializeToString(root)
}

/** How much of the diagram must stay inside the cell, in px, on every axis. */
const PAN_MARGIN = 32
/** A pointer that moved further than this is a pan, not a click on a node. */
const PAN_SLOP = 6
/** A click this soon after a wheel event belongs to the zoom gesture, not to a node. */
const CLICK_AFTER_ZOOM_MS = 150
/** Zoom limits and the step of the corner buttons. */
const MIN_SCALE = 0.5
const MAX_SCALE = 3
const ZOOM_STEP = 1.25

/**
 * Mermaid 12 draws a node as `<g class="node" id="<diagram>-flowchart-n3-7">` and keeps no
 * data attribute; only mermaid's own trailing index changes per render.
 */
const NODE_KEY = /(?:^|-)flowchart-(n\d+)-\d+$/

/**
 * Makes every node with a published snapshot a focusable button, except the one the walk
 * rests at: that node is already where a click would go.
 */
function decorateNodes(host: HTMLElement, nodeIds: ReadonlyMap<string, Sha> | undefined) {
  for (const node of host.querySelectorAll<SVGGElement>("g.node")) {
    const key = NODE_KEY.exec(node.id)?.[1] ?? null
    const jumpable =
      key !== null && nodeIds?.get(key) !== undefined && !node.classList.contains("current")
    if (jumpable) {
      node.setAttribute("role", "button")
      node.setAttribute("tabindex", "0")
      node.setAttribute("data-microtiming-node", "")
      node.style.cursor = "pointer"
    } else {
      node.removeAttribute("role")
      node.removeAttribute("tabindex")
      node.removeAttribute("data-microtiming-node")
      node.style.removeProperty("cursor")
    }
  }
}

/** Clamps one axis so at least PAN_MARGIN px of a `size`-px diagram stays in a `view`-px cell. */
function clampAxis(value: number, size: number, view: number): number {
  const min = PAN_MARGIN - size
  const max = view - PAN_MARGIN
  if (min > max) return (view - size) / 2
  return Math.min(max, Math.max(min, value))
}

/** Applies the pan limit to a view whose diagram renders at `size * scale`. */
function clampView(cell: HTMLElement, size: Size, view: View): View {
  return {
    scale: view.scale,
    x: clampAxis(view.x, size.width * view.scale, cell.clientWidth),
    y: clampAxis(view.y, size.height * view.scale, cell.clientHeight),
  }
}

/** Writes the layer transform; the cell clips it, so nothing here touches layout. */
function moveHost(host: HTMLDivElement | null, view: View) {
  if (host) {
    host.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
  }
}

/**
 * After a render, centre the node the walk rests at, or the whole diagram when nothing is
 * marked. Client rects already carry the scale, so the result is absolute at any zoom.
 */
function centreDiagram(
  host: HTMLDivElement,
  cell: HTMLDivElement,
  scale: number,
): { view: View; size: Size } | null {
  const svg = host.querySelector("svg")
  if (!svg) return null
  const frame = svg.getBoundingClientRect()
  if (frame.width <= 0 || frame.height <= 0) return null
  const size = { width: frame.width / scale, height: frame.height / scale }

  const marked = host.querySelector("g.node.current")
  const node = marked?.getBoundingClientRect()
  const centreX = node ? node.left - frame.left + node.width / 2 : frame.width / 2
  const centreY = node ? node.top - frame.top + node.height / 2 : frame.height / 2

  return {
    view: clampView(cell, size, {
      scale,
      x: cell.clientWidth / 2 - centreX,
      y: cell.clientHeight / 2 - centreY,
    }),
    size,
  }
}

/** Draws the published state graph and marks the node the walk rests at. */
export function MicrotimingGraph({
  source,
  nodeIds,
  onSelectNode,
  label,
  className,
}: MicrotimingGraphProps) {
  const { resolvedTheme } = useTheme()
  const reactId = useId()
  const cellRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<View>({ x: 0, y: 0, scale: 1 })
  const sizeRef = useRef<Size | null>(null)
  const nodeIdsRef = useRef(nodeIds)
  const selectRef = useRef(onSelectNode)
  const suppressClickRef = useRef(false)
  const wheelAtRef = useRef(0)
  const pressRef = useRef<Element | null>(null)
  const dragRef = useRef<{
    id: number
    x: number
    y: number
    panX: number
    panY: number
    viewW: number
    viewH: number
    moved: boolean
  } | null>(null)
  const [state, setState] = useState<RenderState>("loading")
  const [scale, setScale] = useState(1)
  const diagramId = `microtiming-graph-${reactId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`

  // Decoration reads the map at injection time; a new map alone re-decorates below.
  useEffect(() => {
    nodeIdsRef.current = nodeIds
  }, [nodeIds])

  // Gestures are registered once, so the selection callback reaches them through a ref.
  useEffect(() => {
    selectRef.current = onSelectNode
  }, [onSelectNode])

  useEffect(() => {
    let cancelled = false

    async function renderDiagram() {
      const cell = cellRef.current
      const host = hostRef.current
      if (!cell || !host || !source) {
        setState("error")
        return
      }

      // A new source is a new walk state: drop the old layer, keep the zoom, re-centre below.
      const zoom = viewRef.current.scale
      setState("loading")
      sizeRef.current = null
      host.replaceChildren()
      viewRef.current = { x: 0, y: 0, scale: zoom }
      moveHost(host, viewRef.current)

      try {
        // Mermaid's ESM build calls selection.transition without importing d3-transition.
        const [{ default: mermaid }] = await Promise.all([
          import("mermaid"),
          import("d3-transition"),
        ])
        mermaid.initialize(getMermaidConfig(resolvedTheme))
        const { svg, bindFunctions } = await mermaid.render(diagramId, source)

        const mounted = hostRef.current
        if (cancelled || !mounted) return
        mounted.innerHTML = naturalSize(svg)
        bindFunctions?.(mounted)
        decorateNodes(mounted, nodeIdsRef.current)

        const target = cellRef.current ? centreDiagram(mounted, cellRef.current, zoom) : null
        if (target) {
          sizeRef.current = target.size
          viewRef.current = target.view
          moveHost(mounted, target.view)
        }
        setState("ready")
      } catch {
        if (!cancelled) setState("error")
      }
    }

    void renderDiagram()

    return () => {
      cancelled = true
    }
  }, [diagramId, resolvedTheme, source])

  // The map can arrive or change without a new source; decoration is idempotent.
  useEffect(() => {
    const host = hostRef.current
    if (host && state === "ready") decorateNodes(host, nodeIds)
  }, [nodeIds, state])

  /** Zooms about a point given in the cell's own coordinates, keeping that point fixed. */
  const zoomAt = useCallback((cx: number, cy: number, factor: number) => {
    const cell = cellRef.current
    const size = sizeRef.current
    if (!cell || !size) return

    const current = viewRef.current
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * factor))
    if (next === current.scale) return

    const ratio = next / current.scale
    const view = clampView(cell, size, {
      scale: next,
      x: cx - ratio * (cx - current.x),
      y: cy - ratio * (cy - current.y),
    })
    viewRef.current = view
    setScale(view.scale)
    moveHost(hostRef.current, view)
  }, [])

  // The cell owns the wheel: mouse wheel and trackpad pinch both size the diagram.
  useEffect(() => {
    const cell = cellRef.current
    if (!cell) return

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      wheelAtRef.current = performance.now()
      const box = cell.getBoundingClientRect()
      zoomAt(event.clientX - box.left, event.clientY - box.top, 0.95 ** (event.deltaY / 100))
    }

    cell.addEventListener("wheel", onWheel, { passive: false })
    return () => cell.removeEventListener("wheel", onWheel)
  }, [zoomAt])

  const zoomFromCentre = (factor: number) => {
    const cell = cellRef.current
    if (!cell) return
    zoomAt(cell.clientWidth / 2, cell.clientHeight / 2, factor)
  }

  /** The node an event landed on, when the map has a snapshot for it and it is not current. */
  const jumpTarget = useCallback((target: EventTarget | null): Sha | null => {
    if (!(target instanceof Element)) return null
    const node = target.closest("g.node")
    if (!node || node.classList.contains("current")) return null
    const key = NODE_KEY.exec(node.id)?.[1]
    return key ? (nodeIdsRef.current?.get(key) ?? null) : null
  }, [])

  // The cell is a plain div, so its gestures are native listeners: nothing here is a JSX
  // interaction handler, and none of it lands on an a11y rule.
  useEffect(() => {
    const cell = cellRef.current
    if (!cell) return

    // Drag pans the diagram in both axes; touch keeps the browser's native gesture.
    const startPan = (event: PointerEvent) => {
      // Pointer capture can retarget the click to the cell; remember what was actually pressed.
      pressRef.current = event.target instanceof Element ? event.target : null
      if (event.pointerType === "touch" || event.button !== 0) return
      const target = event.target
      if (target instanceof Element && target.closest("button")) return
      event.preventDefault()
      suppressClickRef.current = false
      dragRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        panX: viewRef.current.x,
        panY: viewRef.current.y,
        viewW: cell.clientWidth,
        viewH: cell.clientHeight,
        moved: false,
      }
      cell.setPointerCapture(event.pointerId)
      // Only while dragging: a permanent hint would keep a GPU layer alive.
      if (hostRef.current) hostRef.current.style.willChange = "transform"
    }

    const pan = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || drag.id !== event.pointerId) return

      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > PAN_SLOP) {
        drag.moved = true
      }
      const size = sizeRef.current
      const rawX = drag.panX + event.clientX - drag.x
      const rawY = drag.panY + event.clientY - drag.y
      const zoom = viewRef.current.scale
      const width = size ? size.width * zoom : 0
      const height = size ? size.height * zoom : 0
      const view = {
        scale: zoom,
        x: size ? clampAxis(rawX, width, drag.viewW) : rawX,
        y: size ? clampAxis(rawY, height, drag.viewH) : rawY,
      }

      viewRef.current = view
      moveHost(hostRef.current, view)
    }

    const endPan = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || drag.id !== event.pointerId) return
      // A fast drag can end before a move event reports it; measure the release too.
      const moved =
        drag.moved || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > PAN_SLOP
      // The browser reports the click after this; a real pan must not select its node.
      suppressClickRef.current = moved
      dragRef.current = null
      if (hostRef.current) hostRef.current.style.willChange = ""
      if (cell.hasPointerCapture(event.pointerId)) {
        cell.releasePointerCapture(event.pointerId)
      }
    }

    const onClick = (event: MouseEvent) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false
        return
      }
      // The wheel zooms in place; a click right after it belongs to that gesture.
      if (performance.now() - wheelAtRef.current < CLICK_AFTER_ZOOM_MS) return
      // Capture can retarget the click to the cell itself; only then trust the pressed target.
      const pressed = event.target === cell ? pressRef.current : null
      const node = jumpTarget(event.target) ?? jumpTarget(pressed)
      if (node !== null) selectRef.current?.(node)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return
      const node = jumpTarget(event.target)
      if (node === null) return
      event.preventDefault()
      selectRef.current?.(node)
    }

    cell.addEventListener("pointerdown", startPan)
    cell.addEventListener("pointermove", pan)
    cell.addEventListener("pointerup", endPan)
    cell.addEventListener("pointercancel", endPan)
    cell.addEventListener("click", onClick)
    cell.addEventListener("keydown", onKeyDown)
    return () => {
      cell.removeEventListener("pointerdown", startPan)
      cell.removeEventListener("pointermove", pan)
      cell.removeEventListener("pointerup", endPan)
      cell.removeEventListener("pointercancel", endPan)
      cell.removeEventListener("click", onClick)
      cell.removeEventListener("keydown", onKeyDown)
    }
  }, [jumpTarget])

  const ready = state === "ready"

  return (
    <div
      ref={cellRef}
      aria-hidden={!ready}
      className={cn(
        "relative overflow-hidden cursor-grab select-none active:cursor-grabbing",
        state === "loading" && "min-h-16",
        state === "error" && "hidden",
        className,
      )}>
      <div
        ref={hostRef}
        className="origin-top-left [&_svg]:block [&_svg]:h-auto [&_svg]:max-w-none"
      />
      <div className="border-tech-line bg-surface-overlay/80 absolute right-2 bottom-2 flex items-center border backdrop-blur-sm">
        <IconButton
          className="size-7"
          label={label("controls.zoomOut", "Zoom out")}
          disabled={!ready || scale <= MIN_SCALE}
          onClick={() => zoomFromCentre(1 / ZOOM_STEP)}>
          <Minus aria-hidden />
        </IconButton>
        <IconButton
          className="size-7"
          label={label("controls.zoomIn", "Zoom in")}
          disabled={!ready || scale >= MAX_SCALE}
          onClick={() => zoomFromCentre(ZOOM_STEP)}>
          <Plus aria-hidden />
        </IconButton>
      </div>
    </div>
  )
}

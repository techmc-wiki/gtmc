"use client"

import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import { cn } from "@/lib/cn"
import { getMermaidConfig } from "@/lib/markdown/mermaid-config"
import { useTheme } from "@/lib/theme"

interface SimGraphProps {
  /** A mermaid flowchart; an empty string hides the graph. */
  source: string
  className?: string
}

type RenderState = "loading" | "ready" | "error"

/**
 * Mermaid pins `width: 100%` and an inline `max-width`, so a wide graph collapses into the
 * player's narrow cell and shrinks its labels unreadably. Give the svg its natural size and
 * let the container scroll instead.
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

/** Draws the published state graph and marks the node the walk rests at. */
export function SimGraph({ source, className }: SimGraphProps) {
  const { resolvedTheme } = useTheme()
  const reactId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(
    null,
  )
  const [state, setState] = useState<RenderState>("loading")
  const diagramId = `sim-graph-${reactId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`

  useEffect(() => {
    let cancelled = false

    async function renderDiagram() {
      const container = containerRef.current
      if (!container || !source) {
        setState("error")
        return
      }
      setState("loading")
      container.replaceChildren()

      try {
        // Mermaid's ESM build calls selection.transition without importing d3-transition.
        const [{ default: mermaid }] = await Promise.all([
          import("mermaid"),
          import("d3-transition"),
        ])
        mermaid.initialize(getMermaidConfig(resolvedTheme))
        const { svg, bindFunctions } = await mermaid.render(diagramId, source)

        const host = containerRef.current
        if (cancelled || !host) return
        host.innerHTML = naturalSize(svg)
        bindFunctions?.(host)
        // The cell is shorter than a long chain: keep the highlighted node in view.
        const marked = host.querySelector("g.node.current")
        if (marked) {
          const node = marked.getBoundingClientRect()
          const box = host.getBoundingClientRect()
          host.scrollTop += node.top - box.top - (host.clientHeight - node.height) / 2
          host.scrollLeft += node.left - box.left - (host.clientWidth - node.width) / 2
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

  // Drag the diagram to pan it; touch keeps the native scroll.
  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const host = containerRef.current
    if (!host || event.pointerType === "touch" || event.button !== 0) return
    dragRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: host.scrollLeft,
      top: host.scrollTop,
    }
    host.setPointerCapture(event.pointerId)
  }
  const pan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const host = containerRef.current
    const drag = dragRef.current
    if (!host || !drag || drag.id !== event.pointerId) return
    host.scrollLeft = drag.left - (event.clientX - drag.x)
    host.scrollTop = drag.top - (event.clientY - drag.y)
  }
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.id !== event.pointerId) return
    dragRef.current = null
    containerRef.current?.releasePointerCapture?.(event.pointerId)
  }

  return (
    <div
      ref={containerRef}
      aria-hidden={state !== "ready"}
      onPointerDown={startPan}
      onPointerMove={pan}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      className={cn(
        "custom-bottom-scrollbar cursor-grab select-none active:cursor-grabbing [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none",
        state === "loading" && "min-h-16",
        state === "error" && "hidden",
        className,
      )}
    />
  )
}

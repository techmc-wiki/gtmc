"use client"

import { useEffect, useId, useRef, useState } from "react"

import { cn } from "@/lib/cn"
import { getMermaidConfig } from "@/lib/markdown/mermaid-config"
import { useTheme } from "@/lib/theme"

interface SimGraphProps {
  /** A mermaid flowchart; an empty string hides the graph. */
  source: string
  className?: string
}

type RenderState = "loading" | "ready" | "error"

/** Draws the published state graph and marks the node the walk rests at. */
export function SimGraph({ source, className }: SimGraphProps) {
  const { resolvedTheme } = useTheme()
  const reactId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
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

        if (cancelled || !containerRef.current) return
        containerRef.current.innerHTML = svg
        bindFunctions?.(containerRef.current)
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

  return (
    <div
      ref={containerRef}
      aria-hidden={state !== "ready"}
      className={cn(
        "custom-bottom-scrollbar [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none",
        state === "loading" && "min-h-16",
        state === "error" && "hidden",
        className,
      )}
    />
  )
}

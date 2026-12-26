"use client"

import { Expand } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useId, useRef, useState, type ReactNode } from "react"

import { MediaViewer } from "@/components/markdown/media-viewer"
import { Button } from "@/components/ui/shadcn/button"
import { getMermaidConfig } from "@/lib/markdown/mermaid-config"
import { useTheme } from "@/lib/theme"

interface MermaidDiagramProps {
  children?: ReactNode
}

export function MermaidDiagram({ children }: MermaidDiagramProps) {
  return <MermaidDiagramView>{children}</MermaidDiagramView>
}

function MermaidDiagramView({
  children,
  expanded = false,
}: MermaidDiagramProps & { expanded?: boolean }) {
  const t = useTranslations("CommonA11y")
  const { resolvedTheme } = useTheme()
  const reactId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const source = String(children ?? "").trim()
  const diagramId = `mermaid-${reactId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`

  useEffect(() => {
    let cancelled = false

    async function renderDiagram() {
      const container = containerRef.current
      container?.replaceChildren()
      if (!container || !source) {
        setState("error")
        return
      }

      setState("loading")

      try {
        // A static import would load the browser renderer even on articles without diagrams.
        const { default: mermaid } = await import("mermaid")
        if (cancelled) return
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
    <figure
      aria-label={t("mermaidDiagram")}
      className="guide-line bg-overlay/70 border-border my-6 overflow-hidden border p-3 sm:p-5">
      {!expanded && state === "ready" ? (
        <div className="mb-2 flex justify-end">
          <MediaViewer
            title={t("mermaidDiagram")}
            trigger={
              <Button variant="ghost" size="icon" className="size-11" aria-label={t("viewDiagram")}>
                <Expand aria-hidden="true" />
              </Button>
            }>
            <div className="max-h-[75vh] overflow-auto">
              <MermaidDiagramView expanded>{children}</MermaidDiagramView>
            </div>
          </MediaViewer>
        </div>
      ) : null}
      <div
        ref={containerRef}
        aria-hidden={state !== "ready"}
        className="custom-bottom-scrollbar overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none"
      />
      {state === "loading" ? (
        <output className="text-muted-foreground m-0 text-xs">{t("loadingMermaidDiagram")}</output>
      ) : null}
      {state === "error" ? (
        <div role="alert" className="text-foreground space-y-3">
          <p className="m-0 text-sm">{t("mermaidRenderError")}</p>
          <pre className="border-border bg-foreground/5 overflow-x-auto border p-3 text-xs">
            <code>{source}</code>
          </pre>
        </div>
      ) : null}
    </figure>
  )
}

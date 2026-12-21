"use client"

import { Maximize2 } from "lucide-react"
import type { MermaidError } from "mermaid"
import { useTranslations } from "next-intl"
import { use, useEffect, useId, useRef, useState, type ReactNode } from "react"

import { MediaViewer } from "@/components/markdown/media-viewer"
import { MermaidDiagnosticsContext } from "@/components/markdown/mermaid-diagnostics-context"
import { Button } from "@/components/ui/shadcn/button"
import { getMermaidConfig } from "@/lib/markdown/mermaid-config"
import { useTheme } from "@/lib/theme"

interface MermaidDiagramProps {
  children?: ReactNode
}

type RenderState = { status: "loading" | "ready" } | { status: "error"; diagnostic?: MermaidError }

const loading: RenderState = { status: "loading" }

function MermaidDiagnostic({ error }: { error: MermaidError }) {
  const t = useTranslations("Editor")
  const { line, column, shortMessage: reason } = error
  // Mermaid also reports 1:1 for failures without a source location, such as a size limit.
  const hasLocation =
    error.diagnostics.length > 0 ||
    error.offset > 0 ||
    error.length > 0 ||
    error.code === "UNSUPPORTED_DIAGRAM"

  return (
    <p className="m-0 text-sm wrap-anywhere">
      {hasLocation
        ? t("mermaidDiagnosticAt", { line, column, reason })
        : t("mermaidDiagnostic", { reason })}
    </p>
  )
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
  const [state, setState] = useState<RenderState>(loading)
  const showDiagnostics = use(MermaidDiagnosticsContext)
  const text = String(children ?? "")
  // Keep leading blank lines and indentation in the editor's diagram coordinates.
  const source = showDiagnostics ? text.trimEnd() : text.trim()
  const diagramId = `mermaid-${reactId.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`

  useEffect(() => {
    let cancelled = false

    async function renderDiagram() {
      const container = containerRef.current
      container?.replaceChildren()
      if (!container || !source) {
        setState({ status: "error" })
        return
      }

      setState(loading)
      let MermaidErrorClass: typeof MermaidError | undefined

      try {
        // A static import would load the browser renderer even on articles without diagrams.
        const renderer = await import("mermaid")
        if (cancelled) return
        MermaidErrorClass = renderer.MermaidError
        const { default: mermaid } = renderer
        mermaid.initialize(getMermaidConfig(resolvedTheme))
        const { svg, bindFunctions } = await mermaid.render(diagramId, source)

        if (cancelled || !containerRef.current) return

        containerRef.current.innerHTML = svg
        bindFunctions?.(containerRef.current)
        setState({ status: "ready" })
      } catch (error) {
        if (cancelled) return
        const diagnostic =
          showDiagnostics && MermaidErrorClass && error instanceof MermaidErrorClass
            ? error
            : undefined
        setState({ status: "error", diagnostic })
      }
    }

    void renderDiagram()

    return () => {
      cancelled = true
    }
  }, [diagramId, resolvedTheme, showDiagnostics, source])

  return (
    <figure
      aria-label={t("mermaidDiagram")}
      className="guide-line bg-surface-overlay/70 border-tech-main/35 my-6 overflow-hidden border p-3 sm:p-5">
      {!expanded && state.status === "ready" ? (
        <div className="mb-2 flex justify-end">
          <MediaViewer
            title={t("mermaidDiagram")}
            trigger={
              <Button variant="ghost" size="icon" className="size-11" aria-label={t("viewDiagram")}>
                <Maximize2 aria-hidden="true" />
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
        aria-hidden={state.status !== "ready"}
        className="custom-bottom-scrollbar overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-none"
      />
      {state.status === "loading" ? (
        <output className="text-tech-main/60 m-0 text-xs">{t("loadingMermaidDiagram")}</output>
      ) : null}
      {state.status === "error" ? (
        <div role="alert" className="text-tech-main-dark space-y-3">
          <p className="m-0 text-sm">{t("mermaidRenderError")}</p>
          {state.diagnostic ? <MermaidDiagnostic error={state.diagnostic} /> : null}
          <pre className="border-tech-main/20 bg-tech-main/5 overflow-x-auto border p-3 text-xs">
            <code>{source}</code>
          </pre>
        </div>
      ) : null}
    </figure>
  )
}

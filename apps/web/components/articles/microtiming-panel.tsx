"use client"

import { ChevronDown, ChevronRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { useId, useState, type ReactNode } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"

export interface PlayerPanelProps {
  /** The panel's heading, already translated. */
  title: string
  /** Start expanded; the state then lives in this panel alone. */
  defaultOpen?: boolean
  /** Controlled open state; pass with `onOpenChange` to let the parent own it. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Header controls that sit before the toggle. */
  actions?: ReactNode
  children: ReactNode
  className?: string
}

/**
 * One accordion panel of the simulation player. A body mounts on first open and stays
 * mounted while collapsed, so a canvas keeps its GL context and only loses pixels.
 */
export function PlayerPanel({
  title,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  actions,
  children,
  className,
}: PlayerPanelProps) {
  const t = useTranslations("ponderPlayback")
  const [selfOpen, setSelfOpen] = useState(defaultOpen)
  const open = controlledOpen ?? selfOpen
  // A body mounts the first time it opens and never unmounts, so a canvas keeps its
  // GL context and a hidden mermaid graph is measured against a real box.
  const [mounted, setMounted] = useState(open)
  const bodyId = useId()
  const label = (key: string, fallback: string) => (t.has(key) ? t(key, { name: title }) : fallback)
  const toggleLabel = open
    ? label("controls.collapse", "Collapse")
    : label("controls.expand", "Expand")
  const toggle = () => {
    const next = !open
    if (next) setMounted(true)
    if (controlledOpen === undefined) setSelfOpen(next)
    onOpenChange?.(next)
  }

  return (
    <section data-open={open} className={cn("w-full", className)}>
      <div
        className={cn(
          "flex shrink-0 items-center gap-1.5 px-2 py-1.5",
          open && "border-border border-b",
        )}>
        <span className="text-muted-foreground shrink-0 font-mono text-xs tracking-[0.06em] uppercase">
          {title}
        </span>
        {actions ? <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div> : null}
        <IconButton
          className={cn("size-6 shrink-0", !actions && "ml-auto")}
          label={toggleLabel}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}>
          {open ? (
            <ChevronDown aria-hidden className="size-4" />
          ) : (
            <ChevronRight aria-hidden className="size-4" />
          )}
        </IconButton>
      </div>
      <div id={bodyId} hidden={!open} className="min-h-0 flex-1">
        {mounted ? children : null}
      </div>
    </section>
  )
}

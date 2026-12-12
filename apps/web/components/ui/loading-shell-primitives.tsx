import * as React from "react"

import { CornerBrackets } from "@/components/ui/corner-brackets"
import { cn } from "@/lib/cn"

export function SectionFrame({
  className,
  showBrackets = false,
  children,
  ref,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  showBrackets?: boolean
  ref?: React.Ref<HTMLDivElement>
}) {
  return (
    <div ref={ref} className={cn("panel p-6 sm:p-8", className)} {...props}>
      {showBrackets && <CornerBrackets size="size-2" color="border-border-strong" />}
      {children}
    </div>
  )
}

export function SectionRail({
  label,
  className,
  ref,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  label: string
  ref?: React.Ref<HTMLDivElement>
}) {
  return (
    <div ref={ref} className={cn("mono-label text-muted-foreground", className)} {...props}>
      {label}
    </div>
  )
}

const OPACITY_MAP = {
  high: "bg-accent/20",
  medium: "bg-accent/15",
  low: "bg-accent/10",
} as const

export function SegmentedBar({
  opacity = "medium",
  showBorder = false,
  className,
  ref,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  opacity?: "high" | "medium" | "low"
  showBorder?: boolean
  ref?: React.Ref<HTMLDivElement>
}) {
  return (
    <div
      ref={ref}
      className={cn("h-2", OPACITY_MAP[opacity], showBorder && "border-border border", className)}
      {...props}
    />
  )
}

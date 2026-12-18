import * as React from "react"

import { cn } from "@/lib/cn"

interface PageHeaderProps {
  title: string
  action?: React.ReactNode
  topMargin?: boolean
}

export function PageHeader({ title, action, topMargin = false }: PageHeaderProps) {
  return (
    <div
      className={cn(
        "border-foreground relative border-b-2 pb-6",
        action && "flex flex-col items-start justify-between gap-4 md:flex-row md:items-end",
        topMargin && "mt-8",
      )}>
      <div className={action ? "mb-0 w-full md:w-auto" : ""}>
        <h1 className="type-display text-foreground text-balance">{title}</h1>
      </div>
      {action && <div className="w-full md:w-auto">{action}</div>}
    </div>
  )
}

interface SectionTitleProps {
  children: React.ReactNode
  className?: string
}

export function SectionTitle({ children, className }: SectionTitleProps) {
  return (
    <h2 className={cn("type-section text-foreground border-border mb-6 border-b pb-2", className)}>
      {children}
    </h2>
  )
}

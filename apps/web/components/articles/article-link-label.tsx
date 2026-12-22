"use client"

import { useLinkStatus } from "next/link"
import type { ReactNode } from "react"

import { cn } from "@/lib/cn"

export function ArticleLinkLabel({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  const { pending } = useLinkStatus()
  return (
    <span
      aria-busy={pending || undefined}
      className={cn(
        "aria-busy:decoration-info aria-busy:bg-info/10 aria-busy:underline aria-busy:decoration-2 aria-busy:underline-offset-4",
        className,
      )}>
      {children}
    </span>
  )
}

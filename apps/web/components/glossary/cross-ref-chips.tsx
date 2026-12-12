"use client"

import * as React from "react"

import { cn } from "@/lib/cn"
import type { ParsedRelatedToken } from "@/lib/glossary/related"
import { generateSlug } from "@/lib/glossary/slug"

interface CrossRefChipsProps {
  related: ParsedRelatedToken[]
  onOpenDetail: (slug: string) => void
  className?: string
}

const chipBase =
  "border-border/40 text-muted-foreground hover:text-muted-foreground hover:outline-foreground/30 focus-visible:outline-foreground inline-flex items-center border bg-transparent px-1.5 py-0.5 font-mono text-xs leading-none transition-[outline-color,color] duration-150 hover:outline hover:outline-1 focus-visible:outline focus-visible:outline-1 [text-decoration-line:underline] [text-decoration-style:dotted] [text-underline-offset:3px]"

const labelMap = {
  synonym: "syn:",
  see: "see:",
} as const satisfies Record<ParsedRelatedToken["kind"], string>

export function CrossRefChips({ related, onOpenDetail, className }: CrossRefChipsProps) {
  if (related.length === 0) return null

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1 gap-y-1", className)}>
      {related.map((entry, index) => {
        const isLast = index === related.length - 1
        const display = `${labelMap[entry.kind]}${entry.target}`
        const key = `${entry.kind}-${entry.target}`

        return (
          <React.Fragment key={key}>
            <button
              type="button"
              onClick={() => onOpenDetail(generateSlug(entry.target))}
              className={cn(chipBase, "cursor-pointer")}
              title={entry.target}>
              {display}
            </button>
            {!isLast && (
              <span aria-hidden="true" className="text-muted-foreground/30">
                ,
              </span>
            )}
          </React.Fragment>
        )
      })}
    </span>
  )
}

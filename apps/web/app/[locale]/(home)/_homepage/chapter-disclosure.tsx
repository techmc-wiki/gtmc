"use client"

import { ChevronDown } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/shadcn/button"
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/shadcn/collapsible"

interface ChapterDisclosureProps {
  head: ReactNode
  panel: ReactNode
  sectionCountLabel: string
  sectionsLabel: string
}

/**
 * Chapter row with a shadcn `Collapsible` panel. The panel stays mounted so
 * every section link is server-rendered and crawlable while closed.
 */
export function ChapterDisclosure({
  head,
  panel,
  sectionCountLabel,
  sectionsLabel,
}: ChapterDisclosureProps) {
  return (
    <Collapsible>
      <div className="flex items-center gap-3">
        {head}
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={sectionsLabel}
              className="text-muted-foreground min-h-11 shrink-0 gap-1.5 px-2 sm:min-h-0 [&>svg]:transition-transform [&[aria-expanded=true]>svg]:rotate-180"
            />
          }>
          <span aria-hidden="true" className="mono-label tabular-nums">
            {sectionCountLabel}
          </span>
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </CollapsibleTrigger>
      </div>
      <CollapsiblePanel keepMounted className="t-collapse">
        {panel}
      </CollapsiblePanel>
    </Collapsible>
  )
}

"use client"

import { ChevronDown, Columns3 } from "lucide-react"
import { useTranslations } from "next-intl"
import * as React from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/shadcn/popover"
import { cn } from "@/lib/cn"
import { GLOSSARY_COLUMNS, type GlossaryColumn } from "@/lib/glossary/view-options"

export interface FieldPickerProps {
  visibleColumns: GlossaryColumn[]
  onChange: (columns: GlossaryColumn[]) => void
  className?: string
}

export function FieldPicker({ visibleColumns, onChange, className }: FieldPickerProps) {
  const t = useTranslations("Glossary")
  const [open, setOpen] = React.useState(false)
  const visibleColumnSet = React.useMemo(() => new Set(visibleColumns), [visibleColumns])

  const toggle = React.useCallback(
    (column: GlossaryColumn) => {
      const next = visibleColumnSet.has(column)
        ? visibleColumns.filter((entry) => entry !== column)
        : [...visibleColumns, column]
      onChange(next)
    },
    [onChange, visibleColumnSet, visibleColumns],
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="outline" size="sm" className={cn("min-h-11", className)} />
        }>
        <Columns3 aria-hidden="true" />
        <span>{t("fieldPickerLabel")}</span>
        <ChevronDown aria-hidden="true" />
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        aria-label={t("fieldPickerLabel")}
        className="border-border/30 bg-overlay/95 w-72 border p-0 backdrop-blur-md">
        <div className="custom-vertical-scrollbar max-h-[60vh] overflow-y-auto p-3">
          <ul className="flex flex-col">
            {GLOSSARY_COLUMNS.map((column) => {
              const checked = visibleColumnSet.has(column)
              const label = t(
                column === "term"
                  ? "columnTerm"
                  : column === "shortForm"
                    ? "columnShortForm"
                    : "columnDescription",
              )
              return (
                <li key={column}>
                  <label
                    className={cn(
                      "hover:bg-foreground/5 flex cursor-pointer items-center gap-2.5 px-1.5 py-1.5 transition-colors",
                      checked && "bg-foreground/10",
                    )}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(column)}
                      aria-label={label}
                      className="accent-foreground size-3.5 cursor-pointer"
                    />
                    <span className="text-muted-foreground text-xs font-medium">{label}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  )
}

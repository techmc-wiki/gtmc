"use client"

import { Plus, Search } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import * as React from "react"
import { useCallback, useMemo, useState } from "react"

import { Command, CommandList, CommandItem } from "@/components/ui/shadcn/command"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/shadcn/input-group"
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/shadcn/popover"
import { Separator } from "@/components/ui/shadcn/separator"
import { cn } from "@/lib/cn"
import type { GlossaryEntry } from "@/lib/glossary/manifest"

const MAX_RESULTS = 10

export interface GlossaryRowPickerProps {
  entries: GlossaryEntry[]
  onPick: (slug: string) => void
  onAddNew: (query: string) => void
  className?: string
}

export function GlossaryRowPicker({
  entries,
  onPick,
  onAddNew,
  className = "",
}: GlossaryRowPickerProps) {
  const t = useTranslations("Glossary")
  const chinese = useLocale() === "zh"
  const [query, setQuery] = useState("")
  const [isOpen, setIsOpen] = useState(false)

  const trimmedQuery = query.trim()

  const results = useMemo(() => {
    if (!trimmedQuery) return []
    const needle = trimmedQuery.toLowerCase()
    const matches: GlossaryEntry[] = []
    for (const entry of entries) {
      if (
        entry.fullFormEn.toLowerCase().includes(needle) ||
        entry.shortForm.toLowerCase().includes(needle) ||
        (chinese && entry.translations.zh?.value.toLowerCase().includes(needle))
      ) {
        matches.push(entry)
        if (matches.length >= MAX_RESULTS) break
      }
    }
    return matches
  }, [entries, trimmedQuery, chinese])

  const showNoMatch = isOpen && trimmedQuery.length > 0 && results.length === 0

  const handlePick = useCallback(
    (slug: string) => {
      onPick(slug)
      setQuery("")
      setIsOpen(false)
    },
    [onPick],
  )

  const handleAddNew = useCallback(() => {
    if (!trimmedQuery) return
    onAddNew(trimmedQuery)
    setQuery("")
    setIsOpen(false)
  }, [onAddNew, trimmedQuery])

  return (
    <div className={cn("relative", className)}>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger render={<InputGroup className="w-full" />}>
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" className="text-muted-foreground size-4" />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            aria-label={t("pickerSearch")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setIsOpen(true)
            }}
            onFocus={() => setIsOpen(true)}
            placeholder={t("pickerSearch")}
            autoComplete="off"
            spellCheck={false}
            className="text-sm font-normal"
          />
        </PopoverTrigger>

        <PopoverContent
          align="start"
          sideOffset={4}
          className="max-h-72 w-(--anchor-width) overflow-hidden p-0 shadow-md">
          <Command shouldFilter={false}>
            <CommandList className="max-h-72">
              {results.length > 0 &&
                results.map((entry) => (
                  <CommandItem
                    key={entry.slug}
                    value={entry.slug}
                    onSelect={() => handlePick(entry.slug)}
                    className="cursor-pointer px-3.5 py-2">
                    <div>
                      <div className="type-ui text-foreground font-medium">
                        {chinese && entry.translations.zh
                          ? `${entry.translations.zh.value} (${entry.fullFormEn})`
                          : entry.fullFormEn}
                      </div>
                      <div className="text-muted-foreground mt-0.5 flex items-center gap-1.5 text-xs">
                        {entry.shortForm && <span>{entry.shortForm}</span>}
                        {entry.shortForm && entry.categories.length > 0 && (
                          <Separator
                            orientation="vertical"
                            className="bg-muted-foreground/40 h-3"
                          />
                        )}
                        {entry.categories.length > 0 && <span>{entry.categories.join("; ")}</span>}
                      </div>
                    </div>
                  </CommandItem>
                ))}

              {showNoMatch && (
                <CommandItem
                  value="__add_new__"
                  onSelect={handleAddNew}
                  className="border-border cursor-pointer border-t px-3.5 py-3">
                  <div className="text-foreground flex items-center gap-2 text-sm font-medium">
                    <Plus aria-hidden="true" className="text-info size-4" />
                    <span>{t("pickerAdd", { term: trimmedQuery })}</span>
                  </div>
                </CommandItem>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}

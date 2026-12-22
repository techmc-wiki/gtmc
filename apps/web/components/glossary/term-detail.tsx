"use client"

import { ArrowRight, X } from "lucide-react"
import { useTranslations } from "next-intl"
import * as React from "react"

import { CrossRefChips } from "@/components/glossary/cross-ref-chips"
import { TranslationsList } from "@/components/glossary/translations-list"
import { IconButton } from "@/components/ui/icon-button"
import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Sheet, SheetContent, SheetClose } from "@/components/ui/shadcn/sheet"
import { Link } from "@/i18n/navigation"
import type { GlossaryIndexEntry } from "@/lib/glossary/localized-index"
import type { GlossaryEntryBase } from "@/lib/glossary/manifest"
import { parseRelated } from "@/lib/glossary/related"

interface TermDetailProps {
  entry: GlossaryEntryBase
  locale: string
  directEditUrl?: string
  onOpenRelated: (slug: string) => void
}

function ControversyBadge({ label }: { label: string }) {
  return <Badge variant="pending">{label}</Badge>
}

function TermDetail({ entry, locale, directEditUrl, onOpenRelated }: TermDetailProps) {
  const t = useTranslations("Glossary")
  const parsedRelated = React.useMemo(() => parseRelated(entry.related), [entry.related])

  const hasRegex = entry.regex.trim().length > 0
  const hasRelated = parsedRelated.length > 0

  return (
    <div className="flex flex-col gap-7">
      <section className="relative pl-4">
        <span aria-hidden="true" className="bg-info absolute top-1.5 bottom-1.5 left-0 w-0.5" />
        <h3 className="text-muted-foreground mb-2 text-xs font-medium">{t("columnDescription")}</h3>
        <p className="text-foreground text-[0.9375rem]/7 wrap-break-word sm:text-base/7">
          {entry.description}
        </p>
      </section>

      {hasRegex && (
        <section className="border-border/25 grid border-y py-4 sm:grid-cols-[8rem_1fr] sm:items-start sm:gap-4">
          <h3 className="text-muted-foreground mb-2 text-xs font-medium sm:mb-0 sm:pt-0.5">
            {t("detailRegexLabel")}
          </h3>
          <code className="text-foreground bg-foreground/4 border-border/20 block border px-3 py-2 font-mono text-xs/5 wrap-break-word">
            {entry.regex}
          </code>
        </section>
      )}

      {hasRelated && (
        <section>
          <h3 className="text-muted-foreground mb-3 text-xs font-medium">
            {t("detailRelatedLabel")}
          </h3>
          <CrossRefChips related={parsedRelated} onOpenDetail={onOpenRelated} />
        </section>
      )}

      <section>
        <h3 className="text-muted-foreground mb-3 text-xs font-medium">
          {t("detailTranslationsLabel")}
        </h3>
        <TranslationsList translations={entry.translations} activeLocale={locale} />
      </section>

      <div className="border-border/20 border-t pt-5">
        <Button
          variant="outline"
          className="w-full justify-between"
          render={
            directEditUrl ? (
              <a
                href={directEditUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("editOnGitHub")}
              />
            ) : (
              <Link
                href={`/glossary/edit/new?prefill=${encodeURIComponent(entry.slug)}`}
                locale={locale as "en" | "zh"}
              />
            )
          }>
          <span>{directEditUrl ? t("editOnGitHub") : t("detailEditCta")}</span>
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

interface GlossaryDetailPanelProps {
  entry: GlossaryIndexEntry | null
  locale: string
  directEditUrl?: string
  onClose: () => void
  onOpenRelated: (slug: string) => void
}

export function GlossaryDetailPanel({
  entry,
  locale,
  directEditUrl,
  onClose,
  onOpenRelated,
}: GlossaryDetailPanelProps) {
  const t = useTranslations("Glossary")
  const headingRef = React.useRef<HTMLHeadingElement>(null)

  if (!entry) return null

  const titleId = `glossary-detail-panel-${entry.slug}`
  const descriptionId = `${titleId}-description`
  const hasShortForm = entry.shortForm.trim().length > 0
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}>
      <SheetContent
        side="right"
        showCloseButton={false}
        initialFocus={() => headingRef.current}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="border-border bg-popover w-full gap-0 p-0 sm:w-[min(34rem,calc(100vw-2rem))] sm:max-w-none">
        <header className="border-border bg-overlay/95 relative flex shrink-0 items-start gap-4 border-b px-4 py-4 sm:px-6 sm:py-5">
          <span aria-hidden="true" className="bg-info h-10 w-1 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
              <h2
                ref={headingRef}
                tabIndex={-1}
                id={titleId}
                className="display-title text-foreground text-2xl leading-none tracking-tight text-balance outline-none sm:text-3xl">
                {entry.fullFormEn}
              </h2>
              {hasShortForm && (
                <span className="border-border/25 text-muted-foreground border px-1.5 py-0.5 font-mono text-xs tracking-wider uppercase">
                  {entry.shortForm}
                </span>
              )}
              {entry.isControversial && <ControversyBadge label={t("controversialBadge")} />}
            </div>
            <p id={descriptionId} className="sr-only">
              {entry.description}
            </p>
          </div>
          <SheetClose render={<IconButton label={t("detailPanelClose")} />}>
            <X aria-hidden />
          </SheetClose>
        </header>
        <div className="custom-vertical-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-7 sm:py-7">
          <TermDetail
            entry={entry}
            locale={locale}
            directEditUrl={directEditUrl}
            onOpenRelated={onOpenRelated}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}

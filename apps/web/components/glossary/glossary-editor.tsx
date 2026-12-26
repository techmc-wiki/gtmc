"use client"

import { ArrowLeft, ExternalLink, Plus, Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { memo, useCallback, useEffect, useId, useMemo, useSyncExternalStore } from "react"

import { GlossaryDiffPreview } from "@/components/glossary/glossary-diff-preview"
import { GlossaryEditCard } from "@/components/glossary/glossary-edit-card"
import { GlossaryRowPicker } from "@/components/glossary/glossary-row-picker"
import { PageHeader } from "@/components/ui/headings"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import type { GlossaryEditOperation } from "@/lib/glossary/export"
import {
  addGlossaryTerm,
  hasGlossaryChange,
  localWorkFor,
  pickGlossaryEntry,
  type LocalWorkSnapshot,
} from "@/lib/glossary/local-work"
import type { GlossaryEntry } from "@/lib/glossary/manifest"
import { findDanglingGlossaryRefs } from "@/lib/glossary/rows"

interface GlossaryEditorProps {
  userId: string
  manifestEntries: GlossaryEntry[]
  prefillSlug?: string
  locale: string
  editUrl: string
}

function pickTerm(userId: string, slug: string, entries: ReadonlyMap<string, GlossaryEntry>) {
  const entry = entries.get(slug)
  if (!entry) return
  localWorkFor(userId).update((operations) => pickGlossaryEntry(operations, entry, entries))
}

/** A ref callback. Its stable identity makes it run once, when the card appears. */
function scrollToCard(card: HTMLDivElement | null) {
  card?.scrollIntoView({ block: "nearest" })
}

/** Memoized so that typing in one card does not render the others. */
const OperationItem = memo(function OperationItem({
  operation,
  userId,
  locale,
  manifestEntries,
  prefilled,
}: {
  operation: GlossaryEditOperation
  userId: string
  locale: string
  manifestEntries: GlossaryEntry[]
  prefilled: boolean
}) {
  const { kind, slug, before } = operation

  function replace(next: GlossaryEditOperation) {
    localWorkFor(userId).update((operations) =>
      operations.map((op) => (op.slug === slug ? next : op)),
    )
  }

  return (
    <div ref={prefilled ? scrollToCard : undefined}>
      <GlossaryEditCard
        operation={operation}
        locale={locale}
        onChange={({ after }) => replace({ ...operation, after })}
        onMarkDelete={() => replace({ kind: "delete", slug, before })}
        onRemove={() =>
          localWorkFor(userId).update((operations) => operations.filter((op) => op.slug !== slug))
        }
        danglingRefs={
          kind === "delete"
            ? findDanglingGlossaryRefs(
                slug,
                before?.["Full Form (English)"] ?? slug,
                manifestEntries,
              )
            : undefined
        }
      />
    </div>
  )
})

function StoragePausedNotice({
  status,
  userId,
}: {
  status: "conflict" | "unreadable"
  userId: string
}) {
  const t = useTranslations("Glossary")
  const titleId = useId()
  const conflict = status === "conflict"

  function loadSaved() {
    if (window.confirm(t("editorLoadConfirm"))) localWorkFor(userId).loadSaved()
  }

  function replaceSaved() {
    if (window.confirm(t("editorReplaceConfirm"))) localWorkFor(userId).replaceSaved()
  }

  return (
    <section
      aria-labelledby={titleId}
      className="border-warning/40 bg-overlay sticky bottom-4 z-10 flex flex-col gap-3 border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div role="alert" className="type-ui space-y-1">
        <p id={titleId} className="text-warning font-medium">
          {t(conflict ? "conflictTitle" : "editorUnreadableTitle")}
        </p>
        <p>{t(conflict ? "conflictDescription" : "editorUnreadableDescription")}</p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {conflict && (
          <Button variant="outline" onClick={loadSaved} data-agent-confirm={t("editorLoadConfirm")}>
            {t("conflictLoadOther")}
          </Button>
        )}
        <Button onClick={replaceSaved} data-agent-confirm={t("editorReplaceConfirm")}>
          {t(conflict ? "conflictKeepThis" : "editorUnreadableReplace")}
        </Button>
      </div>
    </section>
  )
}

export function GlossaryEditor({
  userId,
  manifestEntries,
  prefillSlug,
  locale,
  editUrl,
}: GlossaryEditorProps) {
  const t = useTranslations("Glossary")
  const entriesBySlug = useMemo(() => {
    const entries = new Map<string, GlossaryEntry>()
    for (const entry of manifestEntries) entries.set(entry.slug, entry)
    return entries
  }, [manifestEntries])
  const subscribe = useCallback(
    (listener: () => void) => localWorkFor(userId).subscribe(listener),
    [userId],
  )
  // Null until the browser's saved changes have been read.
  const snapshot = useSyncExternalStore<LocalWorkSnapshot | null>(
    subscribe,
    () => localWorkFor(userId).getSnapshot(),
    () => null,
  )

  // Also runs when the router shows a hidden editor again, so following the same
  // "Edit term" link twice brings the term back.
  useEffect(() => {
    if (prefillSlug) pickTerm(userId, prefillSlug, entriesBySlug)
  }, [entriesBySlug, prefillSlug, userId])

  function addTerm(query: string) {
    localWorkFor(userId).update((operations) => addGlossaryTerm(operations, query, entriesBySlug))
  }

  function discard() {
    if (window.confirm(t("editorDiscardConfirm"))) localWorkFor(userId).discard()
  }

  const operations = snapshot?.operations ?? []
  const status = snapshot?.status
  const changes = operations.filter(hasGlossaryChange)
  const invalid = changes.some(
    (op) => op.kind !== "delete" && !op.after?.["Full Form (English)"]?.trim(),
  )

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title={t("editorHeading")}
        action={
          <Button variant="ghost" render={<Link href="/glossary" />}>
            <ArrowLeft aria-hidden="true" />
            {t("editorBack")}
          </Button>
        }
      />
      <div className="border-border bg-card flex flex-col gap-3 border p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <output className="type-ui text-muted-foreground">
          {status === "saved" && operations.length > 0 && t("editorSaved")}
        </output>
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <IconButton
            variant="outline"
            disabled={!status || status === "conflict"}
            onClick={discard}
            data-agent-confirm={t("editorDiscardConfirm")}
            label={t("editorToolbarDiscard")}>
            <Trash2 aria-hidden="true" />
          </IconButton>
          <GlossaryDiffPreview operations={changes} editUrl={editUrl} disabled={invalid} />
        </div>
      </div>
      {status === "failed" && (
        <div role="alert" className="type-ui text-destructive flex flex-wrap items-center gap-3">
          {t("saveFailed")}
          <Button variant="outline" onClick={() => localWorkFor(userId).retry()}>
            {t("retry")}
          </Button>
        </div>
      )}
      {invalid && (
        <p role="alert" className="type-ui text-destructive">
          {t("invalidOperations")}
        </p>
      )}
      <p className="type-ui text-muted-foreground">
        {t("editorGitHubNotice")}{" "}
        <a
          href={editUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring text-info underline underline-offset-4">
          {t("editOnGitHub")} <ExternalLink className="inline size-3.5" aria-hidden="true" />
        </a>
      </p>
      <Link
        href="/glossary/edit?mode=spreadsheet"
        className="focus-ring type-ui text-info inline-flex min-h-11 items-center self-start underline underline-offset-4">
        {t("spreadsheetTitle")}
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <GlossaryRowPicker
          className="flex-1"
          entries={manifestEntries}
          onPick={(slug) => pickTerm(userId, slug, entriesBySlug)}
          onAddNew={addTerm}
        />
        <Button variant="outline" onClick={() => addTerm("")}>
          <Plus aria-hidden="true" />
          {t("editorAddTermButton")}
        </Button>
      </div>
      {snapshot && operations.length === 0 && (
        <p className="type-ui border-border text-muted-foreground border border-dashed p-8 text-center">
          {t("editorEmpty")}
        </p>
      )}
      {operations.map((operation) => (
        <OperationItem
          key={operation.slug}
          operation={operation}
          userId={userId}
          locale={locale}
          manifestEntries={manifestEntries}
          prefilled={operation.slug === prefillSlug}
        />
      ))}
      {(status === "conflict" || status === "unreadable") && (
        <StoragePausedNotice status={status} userId={userId} />
      )}
    </div>
  )
}

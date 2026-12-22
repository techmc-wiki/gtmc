"use client"

import { ArrowLeft, ExternalLink, Plus } from "lucide-react"
import { useTranslations } from "next-intl"

import { GlossaryDiffPreview } from "@/components/glossary/glossary-diff-preview"
import { GlossaryEditCard } from "@/components/glossary/glossary-edit-card"
import { GlossaryEditToolbar } from "@/components/glossary/glossary-edit-toolbar"
import { GlossaryRowPicker } from "@/components/glossary/glossary-row-picker"
import {
  useGlossaryEditor,
  type UseGlossaryEditorOptions,
} from "@/components/glossary/use-glossary-editor"
import { PageHeader } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"
import { findDanglingGlossaryRefs } from "@/lib/glossary/rows"

interface GlossaryEditorProps extends UseGlossaryEditorOptions {
  locale: string
  editUrl: string
}

export function GlossaryEditor(props: GlossaryEditorProps) {
  const t = useTranslations("Glossary")
  const drafts = useTranslations("Drafts")
  const editor = useGlossaryEditor(props)
  const changes = editor.operations.filter(
    (op) =>
      op.kind !== "edit" || GLOSSARY_COLUMNS.some((col) => op.before?.[col] !== op.after?.[col]),
  )
  const invalid = changes.some(
    (op) => op.kind !== "delete" && !op.after?.["Full Form (English)"]?.trim(),
  )

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title={t("editorHeading")}
        action={
          <Button
            variant="ghost"
            render={
              <Link
                href="/profile#saved-work"
                onNavigate={(event) => {
                  if (editor.isSaving || editor.saveError) event.preventDefault()
                }}
              />
            }
            disabled={editor.isSaving || Boolean(editor.saveError)}>
            <ArrowLeft aria-hidden="true" />
            {drafts("backToSavedWork")}
          </Button>
        }
      />
      <GlossaryEditToolbar
        title={editor.title}
        onTitleChange={editor.handleTitleChange}
        onDiscard={editor.handleDiscard}
        isSaving={editor.isSaving}>
        <GlossaryDiffPreview operations={changes} editUrl={props.editUrl} disabled={invalid} />
      </GlossaryEditToolbar>
      {editor.saveError && (
        <div role="alert" className="type-ui text-destructive flex flex-wrap items-center gap-3">
          {editor.saveError}
          <Button variant="outline" onClick={editor.retrySave}>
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
          href={props.editUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring text-info underline underline-offset-4">
          {t("editOnGitHub")} <ExternalLink className="inline size-3.5" aria-hidden="true" />
        </a>
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <GlossaryRowPicker
          className="flex-1"
          entries={props.manifestEntries}
          onPick={editor.handlePick}
          onAddNew={editor.handleAddNew}
        />
        <Button variant="outline" onClick={() => editor.handleAddNew("")}>
          <Plus aria-hidden="true" />
          {t("editorAddTermButton")}
        </Button>
      </div>
      {editor.operations.length === 0 && (
        <p className="type-ui border-border text-muted-foreground border border-dashed p-8 text-center">
          {t("editorEmpty")}
        </p>
      )}
      {editor.operations.map((operation) => (
        <GlossaryEditCard
          key={operation.slug}
          operation={operation}
          locale={props.locale}
          onChange={editor.handleOperationChange}
          onMarkDelete={editor.handleOperationMarkDelete}
          onRemove={editor.handleOperationRemove}
          danglingRefs={
            operation.kind === "delete"
              ? findDanglingGlossaryRefs(
                  operation.slug,
                  operation.before?.["Full Form (English)"] ?? operation.slug,
                  props.manifestEntries,
                )
              : undefined
          }
        />
      ))}
    </div>
  )
}

"use client"

import { useTranslations } from "next-intl"
import * as React from "react"
import { toast } from "sonner"

import { deleteDraftAction } from "@/actions/delete-draft"
import { updateGlossaryDraftAction } from "@/actions/glossary-draft"
import { useRouter } from "@/i18n/navigation"
import type { GlossaryRow } from "@/lib/glossary/csv"
import type { GlossaryEditOperation } from "@/lib/glossary/export"
import type { GlossaryEntry } from "@/lib/glossary/manifest"
import { emptyGlossaryRow, glossaryEntryToRow } from "@/lib/glossary/rows"
import { generateUniqueSlug } from "@/lib/glossary/slug"

const SAVE_DEBOUNCE_MS = 2000

export interface UseGlossaryEditorOptions {
  draftId: string
  initialEtag: string
  initialTitle: string
  initialOperations: GlossaryEditOperation[]
  manifestEntries: GlossaryEntry[]
  prefillSlug?: string
}

interface EditorDraft {
  title: string
  operations: GlossaryEditOperation[]
}

function useGlossaryAutosave(draftId: string, initialEtag: string, draft: EditorDraft) {
  const t = useTranslations("Glossary")
  const router = useRouter()
  const etag = React.useRef(initialEtag)
  const queue = React.useRef<Promise<void> | null>(null)
  const [lastSave, setLastSave] = React.useState<{ draft: EditorDraft; error?: string }>({ draft })
  const [discarding, setDiscarding] = React.useState(false)
  const isSaving = draft !== lastSave.draft
  const saveError = isSaving ? undefined : lastSave.error
  const pendingSave = React.useRef<(() => void) | null>(null)

  React.useEffect(() => () => pendingSave.current?.(), [])

  React.useEffect(() => {
    if (discarding || (!isSaving && !saveError)) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [discarding, isSaving, saveError])

  React.useEffect(() => {
    if (!isSaving || discarding) return
    let active = true
    const save = () => {
      pendingSave.current = null
      // Serialize conditional writes, even when another edit arrives mid-save.
      queue.current = (queue.current ?? Promise.resolve()).then(async () => {
        try {
          const result = await updateGlossaryDraftAction(
            draftId,
            draft.operations,
            draft.title,
            etag.current,
          )
          if (!result.etag) {
            throw new Error(
              result.errors?.general || result.errors?.operations?.join(", ") || t("saveFailed"),
            )
          }
          etag.current = result.etag
          if (active) setLastSave({ draft })
        } catch (error) {
          if (active) {
            setLastSave({ draft, error: error instanceof Error ? error.message : t("saveFailed") })
          }
        }
      })
    }
    pendingSave.current = save
    const timer = setTimeout(save, SAVE_DEBOUNCE_MS)
    return () => {
      active = false
      clearTimeout(timer)
      pendingSave.current = null
    }
  }, [discarding, draft, draftId, isSaving, t])

  async function handleDiscard() {
    if (!window.confirm(t("editorDiscardConfirm"))) return
    setDiscarding(true)
    try {
      await queue.current
      const result = await deleteDraftAction("glossary", draftId, etag.current)
      if (!result.success) throw new Error(result.error || t("deleteFailed"))
      router.push("/draft")
    } catch (error) {
      setDiscarding(false)
      toast.error(error instanceof Error ? error.message : t("deleteFailed"))
    }
  }

  return { isSaving, saveError, handleDiscard }
}

function withPickedEntry(draft: EditorDraft, entry: GlossaryEntry | undefined): EditorDraft {
  if (!entry || draft.operations.some((op) => op.slug === entry.slug)) return draft
  const row = glossaryEntryToRow(entry)
  return {
    ...draft,
    operations: [...draft.operations, { kind: "edit", slug: entry.slug, before: row, after: row }],
  }
}

export function useGlossaryEditor({
  draftId,
  initialEtag,
  initialTitle,
  initialOperations,
  manifestEntries,
  prefillSlug,
}: UseGlossaryEditorOptions) {
  const entriesBySlug = React.useMemo(() => {
    const entries = new Map<string, GlossaryEntry>()
    for (const entry of manifestEntries) entries.set(entry.slug, entry)
    return entries
  }, [manifestEntries])
  const [draft, setDraft] = React.useState(() =>
    withPickedEntry(
      { title: initialTitle, operations: initialOperations },
      prefillSlug ? entriesBySlug.get(prefillSlug) : undefined,
    ),
  )
  const autosave = useGlossaryAutosave(draftId, initialEtag, draft)

  function handleAddNew(query: string) {
    const row = emptyGlossaryRow()
    row["Full Form (English)"] = query.trim()
    setDraft((previous) => {
      const used = new Set(entriesBySlug.keys())
      for (const op of previous.operations) used.add(op.slug)
      const slug = generateUniqueSlug(row["Full Form (English)"] || "new-term", used)
      return {
        ...previous,
        operations: [...previous.operations, { kind: "add", slug, after: row }],
      }
    })
  }

  function handleOperationChange({ slug, after }: { slug: string; after: GlossaryRow }) {
    setDraft((previous) => ({
      ...previous,
      operations: previous.operations.map((op) => (op.slug === slug ? { ...op, after } : op)),
    }))
  }

  function handleOperationMarkDelete(slug: string) {
    setDraft((previous) => ({
      ...previous,
      operations: previous.operations.map((op) =>
        op.slug === slug && op.kind === "edit" ? { kind: "delete", slug, before: op.before } : op,
      ),
    }))
  }

  function handleOperationRemove(slug: string) {
    setDraft((previous) => ({
      ...previous,
      operations: previous.operations.filter((op) => op.slug !== slug),
    }))
  }

  return {
    ...draft,
    ...autosave,
    retrySave: () => setDraft((previous) => ({ ...previous })),
    handleTitleChange: (title: string) => setDraft((previous) => ({ ...previous, title })),
    handlePick: (slug: string) =>
      setDraft((previous) => withPickedEntry(previous, entriesBySlug.get(slug))),
    handleAddNew,
    handleOperationChange,
    handleOperationMarkDelete,
    handleOperationRemove,
  }
}

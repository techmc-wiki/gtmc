"use client"

import { useTranslations } from "next-intl"
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"

import { ERROR_CLASS, HINT_CLASS } from "@/components/microtiming/editor/fields"
import type { Forms } from "@/components/microtiming/editor/use-forms"
import { Button } from "@/components/ui/shadcn/button"
import { cn } from "@/lib/cn"

/** Moves the focus to the Edit button of an entry, or to the panel without one. */
export function useEntryFocus(): [RefObject<HTMLElement | null>, (id?: string) => void] {
  const root = useRef<HTMLElement>(null)
  // A new object each time, so that the same entry can take the focus again.
  const [focus, setFocus] = useState<{ id?: string }>()
  useEffect(() => {
    if (!focus) return
    const { id } = focus
    const target =
      id !== undefined &&
      root.current?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(id)}"]`)
    ;(target || root.current)?.focus()
  }, [focus])
  return [root, (id) => setFocus({ id })]
}

/** Says why a form closed by itself, and which panel has the open one. */
export function FormNotice({ panel, forms }: { panel: "actions" | "bots"; forms: Forms }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const { form, closed } = forms
  return (
    <output className="type-ui text-warning block empty:hidden">
      {form && form.panel !== panel
        ? t("page.otherForm", { panel: t(`${form.panel}.title`) })
        : closed?.panel === panel
          ? t("actions.closed", { name: closed.id })
          : null}
    </output>
  )
}

/** One action or bot with its buttons. `children` is its open form. */
export function EntryRow({
  id,
  summary,
  faults,
  current = false,
  locked,
  onSelect,
  onEdit,
  onRemove,
  children,
}: {
  id: string
  summary: string
  faults: readonly string[]
  /** Its block is selected in the picture. */
  current?: boolean
  /** Another form is open. */
  locked: boolean
  onSelect?: () => void
  /** Absent when the entry can only be removed. */
  onEdit?: () => void
  onRemove: (button: HTMLElement) => void
  children?: ReactNode
}) {
  const t = useTranslations("MicrotimingPlayground.editor.actions")
  return (
    <li data-failing={faults.length ? true : undefined} className="space-y-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!onSelect}
          aria-current={current || undefined}
          className={cn(
            "focus-ring min-h-11 min-w-0 flex-1 px-2 py-1 text-start",
            onSelect && "hover:bg-accent/25 cursor-pointer",
            current && "bg-info/10",
          )}
          onClick={onSelect}>
          <span className="type-ui block font-medium wrap-anywhere">{id}</span>
          <span className={HINT_CLASS}>{summary}</span>
        </button>
        {onEdit ? (
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            data-edit={id}
            disabled={locked}
            aria-label={t("editNamed", { name: id })}
            onClick={onEdit}>
            {t("edit")}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive min-h-11"
          aria-label={t("removeNamed", { name: id })}
          onClick={(event) => onRemove(event.currentTarget)}>
          {t("remove")}
        </Button>
      </div>
      {faults.map((fault) => (
        <p key={fault} className={cn(ERROR_CLASS, "px-2")}>
          {fault}
        </p>
      ))}
      {children}
    </li>
  )
}

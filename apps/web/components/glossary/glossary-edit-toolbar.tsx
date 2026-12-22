"use client"

import { Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Badge } from "@/components/ui/shadcn/badge"
import { Input } from "@/components/ui/shadcn/input"

interface GlossaryEditToolbarProps {
  title: string
  onTitleChange: (title: string) => void
  onDiscard: () => Promise<void>
  isSaving: boolean
  children: ReactNode
}

export function GlossaryEditToolbar({
  title,
  onTitleChange,
  onDiscard,
  isSaving,
  children,
}: GlossaryEditToolbarProps) {
  const t = useTranslations("Glossary")

  return (
    <div className="border-border bg-card flex flex-col gap-3 border p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
      <div className="flex flex-1 items-center gap-3">
        <Input
          type="text"
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder={t("editorTitlePlaceholder")}
          aria-label={t("editorTitlePlaceholder")}
        />
        {isSaving && <Badge variant="pending">{t("saving")}</Badge>}
      </div>
      <div className="flex items-center gap-2 self-end sm:self-auto">
        <IconButton
          variant="outline"
          onClick={onDiscard}
          data-agent-confirm={t("editorDiscardConfirm")}
          label={t("editorToolbarDiscard")}>
          <Trash2 aria-hidden="true" />
        </IconButton>
        {children}
      </div>
    </div>
  )
}

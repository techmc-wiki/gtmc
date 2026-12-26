"use client"

import { Pen } from "lucide-react"
import { useTranslations } from "next-intl"
import { usePathname } from "next/navigation"
import { useCallback, useState } from "react"

import { EditArticleDialog } from "@/components/articles/edit-article-dialog"
import { CopyButton } from "@/components/ui/copy-button"
import { IconButton } from "@/components/ui/icon-button"
import { useDirectEditPreference } from "@/hooks/use-direct-edit-preference"
import { githubDevArticleUrl } from "@/lib/articles/source"
import { cn } from "@/lib/cn"

export interface ArticleHeadingActionsProps {
  editPath: string
  className?: string
}

export function ArticleHeadingActions({ editPath, className }: ArticleHeadingActionsProps) {
  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)}>
      <EditArticleButton editPath={editPath} />
      <CopyArticleButton />
    </div>
  )
}

export interface EditArticleButtonProps {
  editPath: string
  className?: string
}

export function EditArticleButton({ editPath, className }: EditArticleButtonProps) {
  const t = useTranslations("ArticleMeta")
  const [open, setOpen] = useState(false)
  const [directEdit] = useDirectEditPreference()

  return (
    <>
      <IconButton
        className={cn("md:size-8", className)}
        label={t("editArticle")}
        aria-haspopup={directEdit ? undefined : "dialog"}
        onClick={(event) => {
          // Modified clicks keep the link's own behavior and skip the introduction.
          if (directEdit || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          setOpen(true)
        }}
        render={
          <a
            href={githubDevArticleUrl(editPath)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("editArticle")}
          />
        }>
        <Pen className="size-4" aria-hidden="true" />
      </IconButton>
      <EditArticleDialog editPath={editPath} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** Resolves to the current article's raw Markdown through content negotiation. */
export function CopyArticleButton() {
  const t = useTranslations("ArticleMeta")
  const pathname = usePathname()

  const fetchMarkdown = useCallback(async () => {
    const response = await fetch(pathname, {
      headers: { Accept: "text/markdown" },
    })
    if (!response.ok) {
      throw new Error(`Markdown request failed with ${response.status}`)
    }
    return response.text()
  }, [pathname])

  return (
    <CopyButton
      getValue={fetchMarkdown}
      label={t("copyPage")}
      copiedLabel={t("copiedButton")}
      failedLabel={t("copyFailed")}
    />
  )
}

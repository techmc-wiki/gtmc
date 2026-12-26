"use client"

import { ArrowRight, ArrowUpRight } from "lucide-react"
import { useTranslations } from "next-intl"

import { DirectEditCheckbox } from "@/components/articles/direct-edit-checkbox"
import { Button } from "@/components/ui/shadcn/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/shadcn/dialog"
import { Link } from "@/i18n/navigation"
import { githubDevArticleUrl } from "@/lib/articles/source"

interface EditArticleDialogProps {
  editPath: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function EditArticleDialog({ editPath, open, onOpenChange }: EditArticleDialogProps) {
  const t = useTranslations("ArticleAuthoring")
  const openFileLabel = t("editDialog.openFile")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-overlay top-1/2 left-1/2 max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 gap-5 overflow-y-auto p-4 sm:p-6"
        showCloseButton={false}>
        <DialogHeader className="text-left">
          <DialogTitle className="leading-snug">{t("editDialog.title")}</DialogTitle>
          <DialogDescription>{t("editDialog.description")}</DialogDescription>
        </DialogHeader>
        <div className="border-border border-y py-3">
          <p className="type-ui text-muted-foreground">{t("fileLabel")}</p>
          <p className="mono-label text-foreground mt-1 wrap-anywhere">{editPath}</p>
        </div>
        <ol className="type-ui marker:text-muted-foreground list-decimal space-y-2 pl-5 leading-relaxed">
          <li>{t("editDialog.stepBranch")}</li>
          <li>{t("editDialog.stepEdit")}</li>
          <li>{t("editDialog.stepCommit")}</li>
          <li>{t("editDialog.stepPreview")}</li>
        </ol>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {/* The router can keep this page mounted, so leaving must close the dialog. */}
          <Button
            onClick={() => onOpenChange(false)}
            render={<Link href={`/preview/pr?file=${encodeURIComponent(editPath)}#contribute`} />}>
            {t("editDialog.openGuide")}
            <ArrowRight aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            render={
              <a
                href={githubDevArticleUrl(editPath)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={openFileLabel}
              />
            }>
            {openFileLabel}
            <ArrowUpRight aria-hidden="true" />
          </Button>
          <DialogClose render={<Button variant="ghost" />}>{t("editDialog.cancel")}</DialogClose>
        </div>
        <div className="border-border border-t pt-3">
          <DirectEditCheckbox />
          <p className="type-ui text-muted-foreground">{t("editDialog.preferenceHint")}</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}

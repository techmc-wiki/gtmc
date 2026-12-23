"use client"

import { Trash2 } from "lucide-react"
import { useTranslations } from "next-intl"
import { useActionState } from "react"

import { deleteDraftAction } from "@/actions/delete-draft"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/shadcn/dialog"
import type { DraftSummary } from "@/lib/drafts/store"

export function DeletePrivateCopy({
  kind,
  id,
  title,
  etag,
}: Pick<DraftSummary, "kind" | "id" | "title" | "etag">) {
  const t = useTranslations("Drafts")
  const [failed, remove, pending] = useActionState(async () => {
    const result = await deleteDraftAction(kind, id, etag)
    return !result.success
  }, false)
  const label = t("deleteFor", { title })

  return (
    <Dialog>
      <DialogTrigger render={<IconButton label={label} />}>
        <Trash2 aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        className="bg-overlay top-1/2 left-1/2 max-h-[85dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-5 overflow-y-auto p-6"
        showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="leading-snug wrap-anywhere">{label}</DialogTitle>
          <DialogDescription>{t("deleteWarning")}</DialogDescription>
        </DialogHeader>
        {failed && (
          <p className="type-ui text-destructive" role="alert">
            {t("deleteFailed")}
          </p>
        )}
        <form action={remove} className="flex flex-wrap justify-end gap-2">
          <DialogClose render={<Button type="button" variant="outline" />}>
            {t("cancel")}
          </DialogClose>
          <Button type="submit" variant="destructive" disabled={pending}>
            {pending ? t("deleting") : t("deleteDraft")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

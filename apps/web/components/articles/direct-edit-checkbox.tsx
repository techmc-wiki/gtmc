"use client"

import { useTranslations } from "next-intl"

import { Checkbox } from "@/components/ui/shadcn/checkbox"
import { Label } from "@/components/ui/shadcn/label"
import { useDirectEditPreference } from "@/hooks/use-direct-edit-preference"

export function DirectEditCheckbox() {
  const t = useTranslations("ArticleAuthoring")
  const [directEdit, setDirectEdit] = useDirectEditPreference()

  return (
    <Label className="min-h-11 cursor-pointer leading-snug">
      <Checkbox
        checked={directEdit}
        onCheckedChange={(checked) => setDirectEdit(checked === true)}
      />
      {t("directEdit")}
    </Label>
  )
}

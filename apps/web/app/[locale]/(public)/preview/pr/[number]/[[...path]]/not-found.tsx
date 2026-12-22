"use client"

import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"

export default function PreviewNotFound() {
  const t = useTranslations("ArticleAuthoring")
  return (
    <div className="page-container-pb">
      <h1 className="type-section text-foreground">{t("previewUnavailable")}</h1>
      <p className="type-body">{t("notAvailable")}</p>
      <Button render={<Link href="/preview/pr" />}>{t("tryAnother")}</Button>
    </div>
  )
}

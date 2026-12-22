import { ArrowUpRight } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { SectionTitle } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { ARTICLES_GITHUB_DEV_URL, ARTICLES_GITHUB_URL } from "@/lib/articles/source"

export async function ArticleContributionGuide({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  const openEditorLabel = t("openEditor")
  const metadataGuide =
    locale === "zh" ? "CONTRIBUTING_CN.md#frontmatter-指南" : "CONTRIBUTING.md#frontmatter-guide"

  return (
    <section id="contribute" className="max-w-3xl scroll-mt-[calc(var(--site-header-height)+1rem)]">
      <SectionTitle>{t("guideTitle")}</SectionTitle>
      <ol className="marker:text-foreground list-decimal space-y-3 pl-6 leading-relaxed">
        <li>{t("branch")}</li>
        <li>
          {t("files")}{" "}
          <a
            className="focus-ring text-info underline underline-offset-4"
            href={`${ARTICLES_GITHUB_URL}/blob/main/${metadataGuide}`}>
            {t("metadataGuide")}
          </a>
        </li>
        <li className="text-foreground">{t("privacy")}</li>
        <li>{t("pullRequest")}</li>
        <li>{t("revise")}</li>
      </ol>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Button
          render={
            <a
              href={ARTICLES_GITHUB_DEV_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={openEditorLabel}
            />
          }>
          {openEditorLabel}
          <ArrowUpRight aria-hidden="true" />
        </Button>
        <Link href="/editorial-policy" className="text-foreground underline underline-offset-4">
          {t("policy")}
        </Link>
      </div>
    </section>
  )
}

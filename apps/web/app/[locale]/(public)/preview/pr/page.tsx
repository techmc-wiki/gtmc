import { ArrowRight, ArrowUpRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { ArticleContributionGuide } from "@/components/articles/article-contribution-guide"
import { PageHeader } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { Input } from "@/components/ui/shadcn/input"
import { parseArticlePullRequest, previewUrl } from "@/lib/articles/pr-preview"
import { ARTICLES_GITHUB_URL } from "@/lib/articles/source"

interface PreviewGuideProps {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ number?: string | string[] }>
}

export async function generateMetadata({ params }: PreviewGuideProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  return { title: t("previewTitle"), description: t("previewDescription") }
}

export default async function PreviewGuidePage({ params, searchParams }: PreviewGuideProps) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })

  return (
    <div className="page-container">
      <PageHeader title={t("previewTitle")} />
      <Card className="border-t-info max-w-3xl space-y-4 border-t-2">
        <p className="leading-relaxed">{t("previewDescription")}</p>
        <form method="get" className="space-y-2">
          <label htmlFor="pr-number" className="text-foreground text-sm font-medium">
            {t("numberLabel")}
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input
              id="pr-number"
              name="number"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="https://github.com/techmc-wiki/Articles/pull/42"
              required
            />
            <Button type="submit">
              {t("openPreview")}
              <ArrowRight aria-hidden="true" />
            </Button>
          </div>
          <Suspense fallback={null}>
            <PreviewLookup locale={locale} searchParams={searchParams} />
          </Suspense>
        </form>
        <a
          href={`${ARTICLES_GITHUB_URL}/pulls`}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring type-ui inline-flex min-h-11 items-center gap-1 underline underline-offset-4">
          {t("findNumber")}
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </a>
        <p className="text-muted-foreground text-sm leading-relaxed">{t("previewLimits")}</p>
      </Card>
      <ArticleContributionGuide locale={locale} />
    </div>
  )
}

async function PreviewLookup({
  locale,
  searchParams,
}: {
  locale: string
  searchParams: PreviewGuideProps["searchParams"]
}) {
  const { number } = await searchParams
  if (number === undefined) return null
  const parsed = typeof number === "string" ? parseArticlePullRequest(number) : null
  if (parsed !== null) redirect(previewUrl(locale, parsed))

  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  return (
    <p className="text-destructive text-sm" role="alert">
      {t("numberHint")}
    </p>
  )
}

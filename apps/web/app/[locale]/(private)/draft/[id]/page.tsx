import { ArrowLeft, ArrowRight, ArrowUpRight, Download } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { ArticleContributionGuide } from "@/components/articles/article-contribution-guide"
import { DraftStatusBadge } from "@/components/editor/draft-status-badge"
import { PageHeader } from "@/components/ui/headings"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { Link } from "@/i18n/navigation"
import { guardUser } from "@/lib/auth/guards"
import { isArchivedDraftStatus } from "@/lib/drafts/lifecycle"
import { readDraft } from "@/lib/drafts/store"

import { getArticleDraftStatus } from "../article-status"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

type DraftExportProps = { params: Promise<{ id: string; locale: string }> }

export default function DraftExportPage({ params }: DraftExportProps) {
  return (
    <div className="page-container">
      <Suspense fallback={<SegmentedBar opacity="medium" className="h-11 w-64 max-w-full" />}>
        <DraftExport params={params} />
      </Suspense>
    </div>
  )
}

async function DraftExport({ params }: DraftExportProps) {
  const { id, locale } = await params
  const session = await guardUser(locale, `/${locale}/draft/${encodeURIComponent(id)}`)
  const [record, t] = await Promise.all([
    readDraft(session.user.id, id),
    getTranslations({ locale, namespace: "Drafts" }),
  ])
  if (!record || record.draft.kind !== "article") notFound()

  const draft = record.draft
  const status = await getArticleDraftStatus(draft)
  const prNumber = draft.githubPrNum
  const prUrl =
    draft.githubPrUrl ??
    (prNumber ? `https://github.com/techmc-wiki/Articles/pull/${prNumber}` : null)
  const submitted = Boolean(prUrl) || status === "SUBMITTED" || isArchivedDraftStatus(status)
  const downloadLabel = t("downloadZip")
  const pullRequestLabel = prUrl ? t("openPullRequest") : undefined

  return (
    <>
      <PageHeader
        title={t("exportArticle")}
        action={
          <Button variant="ghost" render={<Link href="/draft" />}>
            <ArrowLeft aria-hidden="true" />
            {t("backToDrafts")}
          </Button>
        }
      />
      <Card className="border-t-info max-w-3xl space-y-4 border-t-2">
        <div className="flex flex-wrap items-center gap-3">
          <DraftStatusBadge status={status} />
          <span className="text-muted-foreground text-sm">
            {t("filesCount", { count: draft.files.length })}
          </span>
        </div>
        <h2 className="display-title text-foreground text-2xl wrap-anywhere">
          {draft.title || t("untitledArticle")}
        </h2>
        <p className="leading-relaxed">{t("exportDescription")}</p>
        <p className="text-muted-foreground text-sm leading-relaxed">{t("exportFiles")}</p>
        <Button
          render={
            <a
              href={`/api/draft/${encodeURIComponent(id)}/export`}
              download
              aria-label={downloadLabel}
            />
          }>
          <Download aria-hidden="true" />
          {downloadLabel}
        </Button>
      </Card>
      {submitted ? (
        <p className="max-w-3xl leading-relaxed">{t("submittedNotice")}</p>
      ) : (
        <>
          {status === "PENDING" ? (
            <p className="text-foreground max-w-3xl leading-relaxed">{t("pendingNotice")}</p>
          ) : null}
          <ArticleContributionGuide locale={locale} />
        </>
      )}
      <div className="flex flex-wrap gap-3">
        {prUrl ? (
          <Button
            variant="outline"
            render={
              <a
                href={prUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={pullRequestLabel}
              />
            }>
            {pullRequestLabel}
            <ArrowUpRight aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          variant="outline"
          render={<Link href={prNumber ? `/preview/pr/${prNumber}` : "/preview/pr"} />}>
          {t("previewPullRequest")}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}

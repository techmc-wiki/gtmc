import { BlobError } from "@vercel/blob"
import { ArrowRight, ArrowUpRight, GitFork, GitPullRequest } from "lucide-react"
import type { Metadata } from "next"
import { useFormatter, useTranslations } from "next-intl"
import { getTranslations } from "next-intl/server"
import { Suspense } from "react"

import { PageHeader, SectionTitle } from "@/components/ui/headings"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { Link } from "@/i18n/navigation"
import { ARTICLES_GITHUB_DEV_URL, ARTICLES_GITHUB_URL } from "@/lib/articles/source"
import { guardUser } from "@/lib/auth/guards"
import { type DraftSummary, listDrafts } from "@/lib/drafts/store"
import { GLOSSARY_EDIT_URL, GLOSSARY_GITHUB_URL } from "@/lib/glossary/source"

import { DeletePrivateCopy } from "./delete-private-copy"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default async function DraftDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const [{ user }, t] = await Promise.all([
    guardUser(locale, `/${locale}/draft`),
    getTranslations({ locale, namespace: "Drafts" }),
  ])
  const query = new URLSearchParams({
    q: `is:pr author:${user.githubLogin ?? "@me"} sort:updated-desc`,
  })
  const hasStorage = Boolean(process.env.DRAFT_BLOB_STORE_ID)

  return (
    <div className="page-container">
      <PageHeader title={t("pageTitle")} />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-8">
          <section>
            <SectionTitle className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              {t("continue")}
              {user.githubLogin && (
                <bdi className="mono-label text-muted-foreground wrap-anywhere" translate="no">
                  @{user.githubLogin}
                </bdi>
              )}
            </SectionTitle>
            <div className="flex flex-wrap items-center gap-x-6">
              <PullRequestLink
                href={`${ARTICLES_GITHUB_URL}/pulls?${query}`}
                label={t("articlePrs")}
              />
              <PullRequestLink
                href={`${GLOSSARY_GITHUB_URL}/pulls?${query}`}
                label={t("glossaryPrs")}
              />
              {user.githubLogin && (
                <a
                  className={linkClass}
                  href={`https://github.com/${encodeURIComponent(user.githubLogin)}?tab=repositories&type=fork`}
                  target="_blank"
                  rel="noopener noreferrer">
                  <GitFork aria-hidden="true" className="size-4" />
                  {t("forks")}
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              )}
            </div>
            <p className="type-ui text-muted-foreground mt-2 max-w-prose leading-relaxed">
              {t("resume")}
            </p>
            <Button className="mt-4" variant="outline" render={<Link href="/preview/pr" />}>
              {t("previewPullRequest")} <ArrowRight aria-hidden="true" />
            </Button>
          </section>
          <section>
            <SectionTitle className="mb-3">{t("privateDrafts")}</SectionTitle>
            <Suspense fallback={<SegmentedBar opacity="low" className="h-11 w-full" />}>
              {hasStorage ? (
                <PrivateDrafts authorId={user.id} locale={locale} />
              ) : (
                <p className="type-body text-muted-foreground">{t("unavailable")}</p>
              )}
            </Suspense>
          </section>
        </div>
        <Card className="border-t-info min-w-0 space-y-5 border-t-2">
          <h2 className="type-section">{t("start")}</h2>
          <div className="space-y-3">
            <Button
              className="w-full justify-between"
              render={
                <a
                  href={ARTICLES_GITHUB_DEV_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("newArticle")}
                />
              }>
              {t("newArticle")} <ArrowUpRight aria-hidden="true" />
            </Button>
            <p className="type-ui text-muted-foreground leading-relaxed">{t("articleWorkflow")}</p>
            <Link className={linkClass} href="/preview/pr#contribute">
              {t("guide")} <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="space-y-3 border-t pt-5">
            {hasStorage ? (
              <Button
                variant="outline"
                className="w-full justify-between"
                render={<Link href="/glossary/edit/new" />}>
                {t("newGlossary")} <ArrowRight aria-hidden="true" />
              </Button>
            ) : (
              <Button
                variant="outline"
                className="w-full justify-between"
                render={
                  <a
                    href={GLOSSARY_EDIT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t("editGlossary")}
                  />
                }>
                {t("editGlossary")} <ArrowUpRight aria-hidden="true" />
              </Button>
            )}
            <p className="type-ui text-muted-foreground leading-relaxed">
              {hasStorage ? t("glossaryWorkflow") : t("glossaryDirect")}
            </p>
          </div>
        </Card>
      </div>
    </div>
  )
}

const linkClass =
  "focus-ring type-ui text-foreground hover:text-info inline-flex min-h-11 items-center gap-2 underline underline-offset-4"

function PullRequestLink({ href, label }: { href: string; label: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
      <GitPullRequest className="size-4" aria-hidden="true" />
      {label}
      <ArrowUpRight className="size-4" aria-hidden="true" />
    </a>
  )
}

async function PrivateDrafts({ authorId, locale }: { authorId: string; locale: string }) {
  const t = await getTranslations({ locale, namespace: "Drafts" })
  const drafts = await listDrafts(authorId).catch((error: unknown) => {
    if (!(error instanceof BlobError)) throw error
    return null
  })
  if (!drafts || !drafts.length) {
    return (
      <p className="type-body text-muted-foreground">{drafts ? t("empty") : t("unavailable")}</p>
    )
  }
  return (
    <ul className="divide-border divide-y">
      {drafts.map((draft) => (
        <DraftRow key={draft.id} draft={draft} />
      ))}
    </ul>
  )
}

function DraftRow({ draft }: { draft: DraftSummary }) {
  const format = useFormatter()
  const date = format.dateTime(new Date(draft.updatedAt), { dateStyle: "medium" })
  const t = useTranslations("Drafts")
  const { kind, id, count, githubPrUrl } = draft
  const article = kind === "article"
  const title = draft.title || (article ? t("untitledArticle") : t("untitledGlossary"))
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-2">
        <h3 className="type-title text-foreground leading-snug wrap-anywhere">
          <bdi>{title}</bdi>
        </h3>
        <p className="type-ui text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
          <span>{article ? t("filesCount", { count }) : t("changesCount", { count })}</span>
          <time dateTime={draft.updatedAt}>{t("updatedAt", { date })}</time>
        </p>
        {githubPrUrl && <PullRequestLink href={githubPrUrl} label={t("openPullRequest")} />}
      </div>
      <div className="flex flex-wrap items-start gap-2 sm:justify-end">
        <Button
          variant="outline"
          render={<Link href={article ? `/draft/${id}` : `/glossary/edit/${id}`} />}>
          {article ? t("exportArticle") : t("continueDraft")} <ArrowRight aria-hidden="true" />
        </Button>
        <DeletePrivateCopy kind={kind} id={id} title={title} />
      </div>
    </li>
  )
}

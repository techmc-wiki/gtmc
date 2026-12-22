// eslint-disable-next-line import/no-unassigned-import
import "@gtmc/preprocess/katex.css"
import type { Metadata } from "next"
import { hasLocale } from "next-intl"
import { getTranslations } from "next-intl/server"
import Link from "next/link"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { PageSkeleton } from "@/components/layout/page-skeleton"
import { PreviewArticle } from "@/components/preview/preview-article"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { routing } from "@/i18n/routing"
import { getPullRequestPreview, previewUrl } from "@/lib/articles/pr-preview"
import { encodeSlug } from "@/lib/articles/slug-resolver"
import { ARTICLES_GITHUB_DEV_URL, ARTICLES_GITHUB_URL } from "@/lib/articles/source"

interface Props {
  params: Promise<{ locale: string; number: string; path?: string[] }>
}

const linkClass =
  "focus-ring text-info inline-flex min-h-11 items-center underline underline-offset-4"

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  return {
    title: t("reviewTitle"),
    robots: { index: false, follow: false, noarchive: true },
    alternates: null,
  }
}

export default function PreviewPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <PageSkeleton label="正在加载预览 / Loading preview">
          <SegmentedBar opacity="high" className="h-9 w-2/3" />
          <SegmentedBar opacity="medium" className="h-4 w-full" />
          <SegmentedBar opacity="low" className="h-4 w-3/4" />
        </PageSkeleton>
      }>
      <Preview params={params} />
    </Suspense>
  )
}

async function Preview({ params }: Props) {
  const { locale, number, path } = await params
  if (!hasLocale(routing.locales, locale)) notFound()
  await connection()
  const [preview, t] = await Promise.all([
    getPullRequestPreview(number, path),
    getTranslations({ locale, namespace: "ArticleAuthoring" }),
  ])
  if (preview === "missing") notFound()

  const pullUrl = `${ARTICLES_GITHUB_URL}/pull/${number}`
  if (typeof preview === "string") {
    return (
      <div className="page-container-pb">
        <h1 className="type-section text-foreground">{t("previewUnavailable")}</h1>
        <p className="type-body">{t(`errors.${preview}`)}</p>
        <a className={linkClass} href={pullUrl}>
          GitHub PR #{number}
        </a>
      </div>
    )
  }

  const { article, repository, revision } = preview
  const heading = t("changedArticles")
  return (
    <div className="page-container-pb max-w-4xl wrap-anywhere">
      <header className="text-foreground space-y-3 border-b pb-6">
        <div className="type-ui flex flex-wrap items-center gap-x-6">
          {article ? (
            <Link className={linkClass} href={previewUrl(locale, preview.number)} prefetch={false}>
              {heading}
            </Link>
          ) : null}
          <a className={linkClass} href={pullUrl}>
            {t("discuss", { number })}
          </a>
          <a className={linkClass} href={`${ARTICLES_GITHUB_DEV_URL}/pull/${number}`}>
            {t("editPr")}
          </a>
          <a
            className={linkClass}
            href={`https://github.com/${repository}/commit/${revision}`}
            title={revision}>
            {repository}@{revision.slice(0, 8)}
          </a>
        </div>
        <h1 className="type-section">
          {t("reviewHeading")}
          <bdi>{preview.title}</bdi>
        </h1>
        <p className="type-ui border-warning/40 bg-warning/10 border-l-2 p-4">
          {t("reviewNotice")}
        </p>
      </header>
      {article ? (
        <>
          <a
            className={`${linkClass} type-ui`}
            href={`https://github.com/${repository}/blob/${revision}/${encodeSlug(article.path)}`}>
            <bdi>{article.path}</bdi>
          </a>
          <PreviewArticle preview={preview} article={article} locale={locale} />
        </>
      ) : (
        <section>
          <h2 className="type-section text-foreground mb-4">{heading}</h2>
          {preview.truncated ? <p className="type-ui text-warning mb-4">{t("truncated")}</p> : null}
          {preview.paths.size ? (
            <ul className="bg-card divide-y border">
              {Array.from(preview.paths, (file) => (
                <li key={file}>
                  <Link
                    className={`${linkClass} type-body w-full px-4 py-3`}
                    href={previewUrl(locale, preview.number, file)}
                    prefetch={false}>
                    <bdi>{file}</bdi>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-body">{t("noArticles")}</p>
          )}
        </section>
      )}
    </div>
  )
}

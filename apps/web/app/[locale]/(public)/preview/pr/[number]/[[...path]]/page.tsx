// eslint-disable-next-line import/no-unassigned-import
import "@gtmc/preprocess/katex.css"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"

import { PageSkeleton } from "@/components/layout/page-skeleton"
import { PreviewArticle } from "@/components/preview/preview-article"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { getPullRequestPreview, previewUrl } from "@/lib/articles/pr-preview"
import { encodeSlug } from "@/lib/articles/slug-resolver"

interface Props {
  params: Promise<{ locale: string; number: string; path?: string[] }>
}

const linkClass =
  "focus-ring text-info inline-flex min-h-11 items-center underline underline-offset-4"
const errors = {
  unavailable: {
    zh: "暂时无法从 GitHub 读取此拉取请求。请稍后重试。",
    en: "This pull request is temporarily unavailable from GitHub. Try again later.",
  },
  "too-large": {
    zh: "此文件超过 1 MiB，无法在线预览。请在 GitHub 上查看。",
    en: "This file exceeds the 1 MiB preview limit. View it on GitHub instead.",
  },
  changed: {
    zh: "文件版本与变更列表不一致。请刷新页面以获取最新提交。",
    en: "The file does not match the revision in the change list. Reload for the latest commit.",
  },
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params
  return {
    title: locale === "zh" ? "拉取请求预览" : "Pull request preview",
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
  if (locale !== "zh" && locale !== "en") notFound()
  const zh = locale === "zh"
  await connection()
  const preview = await getPullRequestPreview(number, path)
  if (preview === "missing") notFound()

  const pullUrl = `https://github.com/techmc-wiki/Articles/pull/${number}`
  if (typeof preview === "string") {
    return (
      <div className="page-container-pb">
        <h1 className="type-section text-foreground">{zh ? "无法预览" : "Preview unavailable"}</h1>
        <p className="type-body">{errors[preview][locale]}</p>
        <a className={linkClass} href={pullUrl}>
          GitHub PR #{number}
        </a>
      </div>
    )
  }

  const { article, repository, revision } = preview
  const heading = zh ? "变更的文章" : "Changed articles"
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
            techmc-wiki/Articles #{number}
          </a>
          <a
            className={linkClass}
            href={`https://github.com/${repository}/commit/${revision}`}
            title={revision}>
            {repository}@{revision.slice(0, 8)}
          </a>
        </div>
        <h1 className="type-section">
          {zh ? "拉取请求预览：" : "Pull request preview: "}
          <bdi>{preview.title}</bdi>
        </h1>
        <p className="type-ui border-warning/40 bg-warning/10 border-l-2 p-4">
          {zh
            ? "这是贡献者提交的内容，不代表已发布的文章。预览仅显示仓库中的位图，不运行交互式演示或嵌入内容。"
            : "This is a contributor’s revision, not the published article. Only raster images from the repository are shown. Interactive demos and embeds are disabled."}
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
          {preview.truncated ? (
            <p className="type-ui text-warning mb-4">
              {zh
                ? "GitHub 仅返回前 3,000 个变更文件。"
                : "GitHub lists only the first 3,000 changed files."}
            </p>
          ) : null}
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
            <p className="type-body">
              {zh
                ? "没有可预览的 Markdown 文章。"
                : "No changed Markdown articles are available to preview."}
            </p>
          )}
        </section>
      )}
    </div>
  )
}

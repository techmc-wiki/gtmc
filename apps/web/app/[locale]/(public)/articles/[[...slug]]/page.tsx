import path from "node:path"

import { resolveArticleAssetPath } from "@gtmc/preprocess/articles/article-asset-path"

// eslint-disable-next-line import/no-unassigned-import
import "katex/dist/katex.min.css"
import { type ArticleLocale } from "@gtmc/preprocess/articles/types"
import { getCachedRehypeShiki } from "@gtmc/preprocess/markdown/syntax/rehype-shiki"
import { ArrowRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { notFound, permanentRedirect } from "next/navigation"
import { Suspense, type ReactNode } from "react"

import { ArticleHeadingActions } from "@/components/articles/article-heading-actions"
import { ArticleHighlight } from "@/components/articles/article-highlight"
import {
  ArticleMetadataFull,
  ArticleMetadataAnonymous,
} from "@/components/articles/article-metadata"
import { ArticleNavigation } from "@/components/articles/article-navigation"
import { BookmarkRecorder } from "@/components/articles/bookmark-recorder"
import { RunningHead, ChapterEndMark } from "@/components/articles/chapter-chrome"
import { CodeSourceSummary } from "@/components/articles/code-source-summary"
import { MarkdownRenderer } from "@/components/markdown/markdown-renderer"
import {
  resolveArticleLocale,
  resolveArticleRequest,
  type ArticleTreeNode,
} from "@/lib/articles/article-request"
import { embedTitleInMarkdown, formatArticleDisplayTitle } from "@/lib/articles/article-title"
import { getArticleContentBySlug } from "@/lib/articles/content"
import {
  getArticleAvailableLocales,
  hasArticleLocale,
  loadArticleManifest,
} from "@/lib/articles/manifest"
import {
  getCachedArticleTree,
  getCachedLocalizedArticleEntry,
  getCachedSlugForFilePath,
} from "@/lib/articles/manifest-cached"
import {
  getNavigationBreadcrumbs,
  findNavigationOwner,
  flattenArticleTree,
  getArticleNavigation,
} from "@/lib/articles/navigation-data"
import { resolveAuthorPerson, resolveProfileHandle } from "@/lib/articles/person-resolver"
import { getPublicChapterNav } from "@/lib/articles/public-tree"
import { decodeSlugPath, encodeSlug } from "@/lib/articles/slug-resolver"
import { articleUrl, getArticleAssetUrl } from "@/lib/articles/url"
import {
  calculateReadingMetrics,
  ensureMetaDescriptionLength,
  generateDescription,
} from "@/lib/markdown"
import { getMicrotimingIndex } from "@/lib/microtiming/microtiming-index.server"
import { serializeJsonLd } from "@/lib/seo/json-ld"
import { getSiteUrl } from "@/lib/site-url"

const EMPTY_STRING_ARRAY: string[] = []

// The reader's entire output is selected by the URL, so the segment has no
// shell worth sharing across links and prefetching still works. Wrapping the
// page in a Suspense boundary would only render an empty shell around it.
export const instant = false

export async function generateStaticParams(): Promise<{ locale: string; slug: string[] }[]> {
  const locales: ArticleLocale[] = ["zh", "en"]
  const paramsByLocale = await Promise.all(
    locales.map(async (locale) => {
      const tree = await getCachedArticleTree(locale)
      const collectSlugs = async (nodes: ArticleTreeNode[]): Promise<string[]> => {
        const slugGroups = await Promise.all(
          nodes.map(async (node) => {
            const manifestEntry = await getCachedLocalizedArticleEntry(node.slug, locale)
            const ownSlugs =
              (!node.isFolder || manifestEntry?.hasIntro) && hasArticleLocale(node.slug, locale)
                ? [node.slug]
                : []
            const childSlugs = await collectSlugs(node.children ?? [])
            return [...ownSlugs, ...childSlugs]
          }),
        )
        return slugGroups.flat()
      }

      const slugs = await collectSlugs(tree)
      const entries: Array<{ locale: ArticleLocale; slug: string[] }> = []
      for (const slug of slugs) {
        entries.push({
          locale,
          slug: slug.split("/").filter(Boolean),
        })
      }
      return entries
    }),
  )

  return paramsByLocale.flat()
}

interface ArticlePageProps {
  params: Promise<{
    locale: string
    slug?: string[]
  }>
}

export async function generateMetadata({ params }: ArticlePageProps): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params
  const locale = resolveArticleLocale(rawLocale)
  const slugPath = decodeSlugPath(slug ?? []) || "preface"
  const resolvedRequest = await resolveArticleRequest(slugPath, locale)

  // Throwing here propagates the 404 from generateMetadata; fallback metadata
  // would leave the route indexable as a soft 404.
  if (resolvedRequest === null) {
    notFound()
  }

  const { contentLocale, target, redirectToLocale } = resolvedRequest

  if (!slug?.length || target.redirectToSlug || redirectToLocale) {
    permanentRedirect(`/${redirectToLocale ?? locale}/articles/${encodeSlug(target.canonicalSlug)}`)
  }

  let artifact: Awaited<ReturnType<typeof getArticleContentBySlug>> | null = null
  try {
    artifact = await getArticleContentBySlug(target.canonicalSlug ?? slugPath, contentLocale)
  } catch {
    notFound()
  }

  if (!artifact) {
    notFound()
  }

  try {
    const { content: mdBody, frontmatter: data } = artifact
    const siteUrl = getSiteUrl()
    const effectiveSlug =
      target.canonicalSlug ?? (await getCachedSlugForFilePath(target.filePath)) ?? slugPath
    const canonicalUrl = `${getSiteUrl()}/${contentLocale}/articles/${encodeSlug(effectiveSlug)}`

    const articleTitle = await formatArticleDisplayTitle({
      frontmatterTitle: data["chapter-title"],
      filePath: target.filePath,
      canonicalSlug: target.canonicalSlug,
      index: target.index,
      isPreface: target.isPreface,
      isReadmeIntro: target.isReadmeIntro,
      locale: contentLocale,
    })

    const manifestEntry = await getCachedLocalizedArticleEntry(effectiveSlug, contentLocale)
    const chapterTitle = manifestEntry?.chapterTitleByLocale?.[contentLocale]
    const pageTitle = chapterTitle ? `${chapterTitle}: ${articleTitle}` : articleTitle

    const description = ensureMetaDescriptionLength(
      generateDescription(mdBody, data.description as string | undefined),
      {
        title: articleTitle,
        chapterTitle,
        locale: contentLocale,
      },
    )

    const articlePath = encodeSlug(effectiveSlug)
    const availableLocales = getArticleAvailableLocales(effectiveSlug)
    const defaultLocale = availableLocales.includes("zh") ? "zh" : availableLocales[0]
    const languageAlternates = Object.fromEntries(
      availableLocales.map((availableLocale) => [
        availableLocale,
        `${siteUrl}/${availableLocale}/articles/${articlePath}`,
      ]),
    )

    if (defaultLocale) {
      languageAlternates["x-default"] = `${siteUrl}/${defaultLocale}/articles/${articlePath}`
    }

    const ogImageUrl = `${siteUrl}/api/og/articles/${effectiveSlug}?locale=${contentLocale}`

    return {
      title: pageTitle,
      description,
      alternates: {
        canonical: canonicalUrl,
        languages: languageAlternates,
      },
      openGraph: {
        title: pageTitle,
        description,
        type: "article",
        url: canonicalUrl,
        images: [{ url: ogImageUrl, width: 1200, height: 630, alt: pageTitle }],
      },
      twitter: {
        card: "summary_large_image",
        title: pageTitle,
        description,
        images: [ogImageUrl],
      },
    }
  } catch {
    notFound()
  }
}

async function loadArticlePage(params: ArticlePageProps["params"]) {
  const { locale: rawLocale, slug } = await params
  const locale = resolveArticleLocale(rawLocale)
  const [t, tArticleMeta] = await Promise.all([
    getTranslations({ locale, namespace: "Article" }),
    getTranslations({ locale, namespace: "ArticleMeta" }),
  ])

  const slugPath = decodeSlugPath(slug ?? []) || "preface"
  const resolvedRequest = await resolveArticleRequest(slugPath, locale)

  if (resolvedRequest === null) {
    notFound()
  }

  const { contentLocale, target, redirectToLocale } = resolvedRequest

  if (!slug?.length || target.redirectToSlug || redirectToLocale) {
    permanentRedirect(`/${redirectToLocale ?? locale}/articles/${encodeSlug(target.canonicalSlug)}`)
  }

  const artifact = await getArticleContentBySlug(target.canonicalSlug ?? slugPath, contentLocale)

  if (!artifact) {
    notFound()
  }

  const {
    content: renderedContent,
    codeReferences,
    frontmatter: data,
    assets: articleAssetUrls,
    translationStatus,
  } = artifact
  const [articleTitle, tree] = await Promise.all([
    formatArticleDisplayTitle({
      frontmatterTitle: data["chapter-title"],
      filePath: target.filePath,
      canonicalSlug: target.canonicalSlug,
      index: target.index,
      isPreface: target.isPreface,
      isReadmeIntro: target.isReadmeIntro,
      locale: contentLocale,
    }),
    getPublicChapterNav(contentLocale),
  ])
  const currentSlug = target.canonicalSlug || slugPath
  const runningHeadOwner = findNavigationOwner(tree, currentSlug)
  const runningHeadChapters = getNavigationBreadcrumbs(tree, currentSlug)
  const isStructuralAppendix = runningHeadOwner?.isAppendix ?? false
  const embeddedArticleContent = embedTitleInMarkdown(renderedContent, articleTitle)

  const editPath = normalizeDraftTargetPath(target.filePath)

  const { wordCount, readingTime } = calculateReadingMetrics(renderedContent)
  const shikiPlugin = await getCachedRehypeShiki(
    renderedContent,
    path.join(process.cwd(), "data", ".shiki-cache.json"),
  )

  const siteUrl = getSiteUrl()
  const effectiveSlug =
    target.canonicalSlug ?? (await getCachedSlugForFilePath(target.filePath)) ?? slugPath
  const canonicalUrl = `${siteUrl}/${contentLocale}/articles/${encodeSlug(effectiveSlug)}`
  const manifestEntry = await getCachedLocalizedArticleEntry(effectiveSlug, contentLocale)
  const chapterTitle = manifestEntry?.chapterTitleByLocale?.[contentLocale]
  const description = ensureMetaDescriptionLength(
    generateDescription(renderedContent, data.description as string | undefined),
    {
      title: articleTitle,
      chapterTitle,
      locale: contentLocale,
    },
  )

  const author = data.author as string | undefined
  const coAuthors: string[] = (data.coAuthors as string[] | undefined) ?? EMPTY_STRING_ARRAY
  const createdAt = data.created as string | undefined
  const lastModified = data.lastmod as string | undefined
  const isAdvanced = data["is-advanced"] === true
  const isRevising = manifestEntry?.isRevising === true

  const allAuthors = [...new Set([author, ...coAuthors].filter(Boolean) as string[])]
  const profileManifest = loadArticleManifest()
  const profileHandles = [
    ...new Set(allAuthors.map((name) => resolveProfileHandle(name, profileManifest) ?? name)),
  ]
  const authorArray = profileHandles.map((handle) => ({
    "@type": "Person" as const,
    "@id": `${siteUrl}/${locale}/authors/${encodeURIComponent(handle)}#person`,
    name: resolveAuthorPerson(handle).name,
    url: `${siteUrl}/${locale}/authors/${encodeURIComponent(handle)}`,
  }))
  const isTranslationStale =
    locale === "en" &&
    manifestEntry?.translationFreshnessByLocale.en === "stale" &&
    translationStatus !== undefined

  const bannerSrc = (data.banner as { src?: string } | undefined)?.src
  const bannerPath = resolveBannerPath(bannerSrc, target.filePath)
  const bannerAssetUrl = bannerPath ? getArticleAssetUrl(articleAssetUrls, bannerPath) : null
  const bannerUrl = bannerAssetUrl ? toAbsoluteAssetUrl(bannerAssetUrl, siteUrl) : null
  const bannerAlt = (data.banner as { alt?: string } | undefined)?.alt || articleTitle

  const bannerPreloadHref = bannerAssetUrl

  const { breadcrumbJsonLd, techArticleJsonLd } = buildArticleStructuredData({
    articleTitle,
    authorArray,
    bannerUrl,
    canonicalUrl,
    chapterTitle,
    createdAt,
    effectiveSlug,
    isAdvanced,
    lastModified,
    locale,
    readingTime,
    runningHeadChapters,
    siteUrl,
    wordCount,
    description,
  })

  const flattenedArticles = flattenArticleTree(tree)
  const navigation = await getArticleNavigation(currentSlug, flattenedArticles, locale)
  const stage: ArticlePageStage = {
    advanced: isAdvanced,
    revising: isRevising,
  }
  const headerVariant: ArticlePageHeaderVariant =
    author && createdAt && lastModified
      ? {
          kind: "attributed",
          authorName: profileHandles[0] ?? author,
          coAuthors: profileHandles.slice(1),
        }
      : { kind: "anonymous" }

  return {
    contentProps: {
      articleTitle,
      bannerPreloadHref,
      articleAssetUrls,
      breadcrumbJsonLd,
      contentLocale,
      codeReferences,
      currentSlug,
      editPath,
      effectiveSlug,
      embeddedArticleContent,
      isTranslationStale,
      locale,
      navigation,
      runningHeadChapterIndex: runningHeadOwner?.index,
      runningHeadChapters,
      runningHeadIsAppendix: isStructuralAppendix,
      runningHeadIsPreface: Boolean(target.isPreface && !runningHeadOwner),
      shikiPlugin,
      t,
      tArticleMeta,
      targetFilePath: target.filePath,
      techArticleJsonLd,
      translationStatus,
    },
    headerProps: {
      articleTitle,
      bannerAlt,
      bannerPath: bannerAssetUrl,
      canonicalUrl,
      createdAt,
      filePath: target.filePath,
      lastModified,
      readingTime,
      stage,
      variant: headerVariant,
      wordCount,
    },
  }
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { contentProps, headerProps } = await loadArticlePage(params)

  return <ArticlePageContent {...contentProps} header={<ArticlePageHeader {...headerProps} />} />
}

type ArticlePageStage = { advanced: boolean; revising: boolean }

type ArticlePageHeaderVariant =
  | { kind: "anonymous" }
  | { kind: "attributed"; authorName: string; coAuthors: string[] }

interface ArticlePageHeaderProps {
  articleTitle: string
  bannerAlt: string
  bannerPath: string | null
  canonicalUrl: string
  createdAt: string | undefined
  filePath: string
  lastModified: string | undefined
  readingTime: number
  stage: ArticlePageStage
  variant: ArticlePageHeaderVariant
  wordCount: number
}

function ArticlePageHeader({
  articleTitle,
  bannerAlt,
  bannerPath,
  canonicalUrl,
  createdAt,
  filePath,
  lastModified,
  readingTime,
  stage,
  variant,
  wordCount,
}: ArticlePageHeaderProps) {
  return variant.kind === "attributed" && createdAt && lastModified ? (
    <ArticleMetadataFull
      title={articleTitle}
      author={variant.authorName}
      coAuthors={variant.coAuthors}
      createdAt={createdAt}
      lastModified={lastModified}
      canonicalUrl={canonicalUrl}
      filePath={filePath}
      wordCount={wordCount}
      readingTime={readingTime}
      isAdvanced={stage.advanced}
      isRevising={stage.revising}
      bannerPath={bannerPath}
      bannerAlt={bannerAlt}
    />
  ) : (
    <ArticleMetadataAnonymous
      title={articleTitle}
      canonicalUrl={canonicalUrl}
      attributionDate={lastModified || createdAt}
      filePath={filePath}
      wordCount={wordCount}
      readingTime={readingTime}
      isAdvanced={stage.advanced}
      isRevising={stage.revising}
      bannerPath={bannerPath}
      bannerAlt={bannerAlt}
    />
  )
}

interface ArticlePageContentProps {
  articleTitle: string
  articleAssetUrls?: Record<string, string>
  bannerPreloadHref: string | null
  breadcrumbJsonLd: object
  contentLocale: ArticleLocale
  codeReferences: NonNullable<Awaited<ReturnType<typeof getArticleContentBySlug>>>["codeReferences"]
  currentSlug: string
  editPath: string
  effectiveSlug: string
  embeddedArticleContent: string
  header: ReactNode
  isTranslationStale: boolean
  locale: ArticleLocale
  navigation: Awaited<ReturnType<typeof getArticleNavigation>>
  runningHeadChapterIndex: number | undefined
  runningHeadChapters: Awaited<ReturnType<typeof getNavigationBreadcrumbs>>
  runningHeadIsAppendix: boolean
  runningHeadIsPreface: boolean
  shikiPlugin: Awaited<ReturnType<typeof getCachedRehypeShiki>>
  t: Awaited<ReturnType<typeof getTranslations>>
  tArticleMeta: Awaited<ReturnType<typeof getTranslations>>
  targetFilePath: string
  techArticleJsonLd: object
  translationStatus: NonNullable<
    Awaited<ReturnType<typeof getArticleContentBySlug>>
  >["translationStatus"]
}

function ArticlePageContent({
  articleTitle,
  articleAssetUrls,
  bannerPreloadHref,
  breadcrumbJsonLd,
  contentLocale,
  codeReferences,
  currentSlug,
  editPath,
  effectiveSlug,
  embeddedArticleContent,
  header,
  isTranslationStale,
  locale,
  navigation,
  runningHeadChapterIndex,
  runningHeadChapters,
  runningHeadIsAppendix,
  runningHeadIsPreface,
  shikiPlugin,
  t,
  tArticleMeta,
  targetFilePath,
  techArticleJsonLd,
  translationStatus,
}: ArticlePageContentProps) {
  return (
    <div className="border-tech-line bg-surface relative min-h-screen min-w-0 border p-6 sm:p-8">
      {bannerPreloadHref ? (
        <link rel="preload" as="image" href={bannerPreloadHref} fetchPriority="high" />
      ) : null}
      <BookmarkRecorder slug={currentSlug} title={articleTitle} />
      {runningHeadChapters.length > 0 && (
        <RunningHead
          chapters={runningHeadChapters}
          locale={locale}
          chapterIndex={runningHeadChapterIndex}
          chapterIsAppendix={runningHeadIsAppendix}
          isPreface={runningHeadIsPreface}
        />
      )}
      {header}
      <CodeSourceSummary
        label={tArticleMeta("codeBasis")}
        mixedLabel={tArticleMeta("mixedVersions")}
        referenceLabel={tArticleMeta("codeReferences", { count: codeReferences.length })}
        references={codeReferences}
      />
      <TranslationNotices
        contentLocale={contentLocale}
        effectiveSlug={effectiveSlug}
        isTranslationStale={isTranslationStale}
        locale={locale}
        t={t}
        translationStatus={translationStatus}
      />
      <article lang={contentLocale} className="article-prose min-w-0" data-article-content>
        <MarkdownRenderer
          content={embeddedArticleContent}
          codeReferences={codeReferences}
          locale={locale}
          assetUrls={articleAssetUrls}
          rawPath={targetFilePath}
          shikiPlugin={shikiPlugin}
          headingAction={<ArticleHeadingActions editPath={editPath} />}
          microtimingIndex={getMicrotimingIndex()}
        />
      </article>
      <ChapterEndMark />
      {(navigation.prev || navigation.next) && (
        <ArticleNavigation
          locale={locale}
          next={navigation.next}
          nextLabel={tArticleMeta("next")}
          prev={navigation.prev}
          prevLabel={tArticleMeta("prev")}
        />
      )}
      <Suspense>
        <ArticleHighlight />
      </Suspense>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={serializeJsonLd(techArticleJsonLd)}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={serializeJsonLd(breadcrumbJsonLd)}
      />
    </div>
  )
}

function TranslationNotices({
  contentLocale,
  effectiveSlug,
  isTranslationStale,
  locale,
  t,
  translationStatus,
}: Pick<
  ArticlePageContentProps,
  "contentLocale" | "effectiveSlug" | "isTranslationStale" | "locale" | "t" | "translationStatus"
>) {
  const isTranslationPending = contentLocale !== locale
  return (
    <>
      {isTranslationPending ? (
        <aside
          data-testid="translation-pending-notice"
          aria-labelledby="translation-pending-label"
          className="mt-4 border border-amber-500/40 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100">
          <p
            id="translation-pending-label"
            data-testid="translation-pending-badge"
            className="font-mono text-xs tracking-[0.2em] text-amber-700 uppercase dark:text-amber-300">
            {t("translationPending")}
          </p>
          <p className="mt-2 text-sm/relaxed">{t("translationFallbackBody")}</p>
          <a
            href={`/${contentLocale}/articles/${encodeSlug(effectiveSlug)}`}
            className="mt-3 inline-flex min-h-11 items-center font-mono text-xs tracking-wider text-amber-900 underline decoration-amber-700/50 underline-offset-4 transition-colors hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 dark:text-amber-100 dark:hover:text-amber-300 dark:focus-visible:outline-amber-300">
            {t("translationFallbackCta")}
            <ArrowRight aria-hidden="true" className="ml-1 size-3.5" />
          </a>
        </aside>
      ) : null}
      {isTranslationStale && translationStatus ? (
        <aside
          data-testid="translation-stale-badge"
          aria-labelledby="translation-outdated-label"
          className="mt-4 border border-amber-500/40 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100">
          <p
            id="translation-outdated-label"
            className="font-mono text-xs tracking-[0.2em] text-amber-700 uppercase dark:text-amber-300">
            {t("translationOutdatedLabel")}
          </p>
          <p className="mt-2 text-sm/relaxed">
            {t("translationOutdatedPrefix")}{" "}
            <a
              href={translationStatus.latestOriginalCommitUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={t("translationLatestCommitAria", {
                sha: translationStatus.latestOriginalRevision.slice(0, 7),
              })}
              className="font-mono underline decoration-amber-700/50 underline-offset-4 transition-colors hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 dark:hover:text-amber-300 dark:focus-visible:outline-amber-300">
              {translationStatus.latestOriginalRevision.slice(0, 7)}
            </a>
            {". "}
            {t("translationOutdatedLag", {
              commitLag: translationStatus.commitLag,
              dayLag: translationStatus.dayLag,
            })}
          </p>
        </aside>
      ) : null}
    </>
  )
}

function normalizeDraftTargetPath(filePath: string) {
  if (filePath === "README.md" || filePath.endsWith("/README.md")) {
    return filePath
  }

  return filePath.replace(/\.md$/, "")
}

function toAbsoluteAssetUrl(assetUrl: string, siteUrl: string): string {
  if (assetUrl.startsWith("https://") || assetUrl.startsWith("http://")) {
    return assetUrl
  }

  return `${siteUrl}${assetUrl}`
}

function resolveBannerPath(bannerSrc: string | undefined, filePath: string): string | null {
  return resolveArticleAssetPath(bannerSrc, filePath)
}

function buildArticleStructuredData({
  articleTitle,
  authorArray,
  bannerUrl,
  canonicalUrl,
  chapterTitle,
  createdAt,
  description,
  effectiveSlug,
  isAdvanced,
  lastModified,
  locale,
  readingTime,
  runningHeadChapters,
  siteUrl,
  wordCount,
}: {
  articleTitle: string
  authorArray: Array<{ "@type": "Person"; "@id": string; name: string; url: string }>
  bannerUrl: string | null
  canonicalUrl: string
  chapterTitle: string | undefined
  createdAt: string | undefined
  description: string
  effectiveSlug: string
  isAdvanced: boolean
  lastModified: string | undefined
  locale: ArticleLocale
  readingTime: number
  runningHeadChapters: Awaited<ReturnType<typeof getNavigationBreadcrumbs>>
  siteUrl: string
  wordCount: number
}) {
  const techArticleJsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle" as const,
    headline: articleTitle,
    url: canonicalUrl,
    ...(createdAt ? { datePublished: createdAt } : {}),
    ...(lastModified ? { dateModified: lastModified } : {}),
    ...(authorArray.length > 0 ? { author: authorArray } : {}),
    description,
    wordCount,
    timeRequired: `PT${readingTime}M`,
    ...(chapterTitle ? { articleSection: chapterTitle } : {}),
    proficiencyLevel: isAdvanced ? "Expert" : "Beginner",
    ...(bannerUrl ? { image: bannerUrl } : {}),
  }
  const itemListElement: Array<{
    "@type": "ListItem"
    position: number
    name: string
    item: string
  }> = [
    {
      "@type": "ListItem",
      position: 1,
      name: "Home",
      item: `${siteUrl}/${locale}`,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Articles",
      item: `${siteUrl}/${locale}/articles/preface`,
    },
  ]

  for (const chapter of runningHeadChapters) {
    if (chapter.slug !== effectiveSlug) {
      itemListElement.push({
        "@type": "ListItem",
        position: itemListElement.length + 1,
        name: chapter.title,
        item: `${siteUrl}/${locale}${articleUrl(chapter.slug)}`,
      })
    }
  }

  itemListElement.push({
    "@type": "ListItem",
    position: itemListElement.length + 1,
    name: articleTitle,
    item: canonicalUrl,
  })

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList" as const,
    itemListElement,
  }

  return { breadcrumbJsonLd, techArticleJsonLd }
}

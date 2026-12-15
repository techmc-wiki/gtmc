"use client"

import { resolveAuthorPersonFromData } from "@gtmc/preprocess/articles/people"
import { ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { useCallback, useId, useMemo, useState, type ReactNode } from "react"

import { AdvancedMarker } from "@/components/articles/advanced-marker"
import { MediaViewer } from "@/components/markdown/media-viewer"
import { CopyButton } from "@/components/ui/copy-button"
import { IconButton } from "@/components/ui/icon-button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/shadcn/avatar"
import { Badge } from "@/components/ui/shadcn/badge"
import { Separator } from "@/components/ui/shadcn/separator"
import { useMounted } from "@/hooks/use-mounted"
import { Link } from "@/i18n/navigation"
import { ARTICLE_PEOPLE_DATA } from "@/lib/articles/people-data"
import { getArticleAssetPublicUrl } from "@/lib/articles/url"
import { cn } from "@/lib/cn"
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format-time"

interface ArticleBannerProps {
  src: string
  alt: string
}

function ArticleBanner({ src, alt }: ArticleBannerProps) {
  const t = useTranslations("CommonA11y")
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading")

  return (
    <figure className="border-tech-main/40 bg-surface-overlay/60 mb-8 border">
      {status !== "error" && (
        <div
          className={`t-skel relative aspect-21/9 w-full overflow-hidden ${status === "loaded" ? "is-revealed" : ""}`}
          aria-busy={status === "loading"}>
          <div className="t-skel-skeleton is-pulsing pointer-events-none" aria-hidden="true">
            <div className="bg-tech-accent/20 size-full" />
          </div>
          <MediaViewer
            title={alt}
            trigger={
              <button
                type="button"
                disabled={status !== "loaded"}
                aria-label={t("viewImage", { alt })}
                className="t-skel-content focus-visible:outline-tech-signal size-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] disabled:cursor-default">
                <Image
                  src={src}
                  alt={alt}
                  fill
                  sizes="(max-width: 768px) 100vw, (max-width: 1200px) 90vw, 80vw"
                  className="object-cover"
                  priority
                  unoptimized={src.startsWith("/article-assets/")}
                  onLoad={() => setStatus("loaded")}
                  onError={() => setStatus("error")}
                />
              </button>
            }>
            <div className="relative h-[min(75vh,60rem)] w-full">
              <Image
                src={src}
                alt={alt}
                fill
                sizes="96vw"
                className="object-contain"
                unoptimized={src.startsWith("/article-assets/")}
              />
            </div>
          </MediaViewer>
        </div>
      )}
      <figcaption className="border-tech-main/30 text-tech-main/80 border-t px-3 py-2 text-sm">
        {alt}
      </figcaption>
    </figure>
  )
}

interface ArticleLicenseNoticeProps {
  title: string
  canonicalUrl: string
  attributionDate?: string
  authors?: string[]
}

const DEFAULT_AUTHORS: string[] = []

function ArticleLicenseNotice({
  title,
  canonicalUrl,
  attributionDate,
  authors = DEFAULT_AUTHORS,
}: ArticleLicenseNoticeProps) {
  const t = useTranslations("ArticleMeta")
  const orderedAuthors = [...new Set(authors)]
  const sortedAuthors = [...orderedAuthors].toSorted((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: "base" }),
  )
  const formattedAttributionDate = attributionDate
    ? formatAbsoluteTime(attributionDate, false)
    : null
  const attributionDateLabel =
    formattedAttributionDate && formattedAttributionDate !== "Invalid Date"
      ? formattedAttributionDate
      : null
  const attributionAuthors =
    orderedAuthors.length > 7 ? [orderedAuthors[0], orderedAuthors.at(-1), "et al."] : sortedAuthors
  const attributionLabel = [
    `“${title}” - Graduate Texts in Minecraft (${canonicalUrl})`,
    attributionAuthors.length > 0 ? attributionAuthors.join(", ") : null,
    attributionDateLabel,
    "CC BY-NC-SA 4.0",
  ]
    .filter(Boolean)
    .join(", ")

  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Link
        href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
        target="_blank"
        rel="noopener noreferrer"
        className="decoration-tech-main/30 hover:text-tech-main-dark hover:decoration-tech-main-dark underline underline-offset-4 transition-colors">
        CC BY-NC-SA 4.0
      </Link>
      <CopyButton
        getValue={() => attributionLabel}
        label={t("copySuggestedAttributionAria")}
        copiedLabel={t("copiedButton")}
        failedLabel={t("copyFailed")}
      />
    </span>
  )
}

interface ArticleMetadataLayoutProps {
  title: string
  filePath: string
  isAdvanced?: boolean
  isRevising?: boolean
  bannerPath?: string | null
  bannerAlt?: string
  pathLabel?: string
  children: ReactNode
}

function ArticleMetadataLayout({
  title,
  filePath,
  isAdvanced,
  isRevising,
  bannerPath,
  bannerAlt,
  pathLabel = "PATH:",
  children,
}: ArticleMetadataLayoutProps) {
  const t = useTranslations("ArticleMeta")

  return (
    <header>
      <div className="guide-line bg-surface-overlay/80 text-tech-main relative mb-5 border p-3 font-mono text-xs sm:mb-6 sm:p-3">
        <div className="text-tech-main/50 hidden flex-wrap items-center gap-x-3 gap-y-2 sm:flex">
          {isRevising ? (
            <span className="border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-xs font-bold tracking-widest text-amber-700 uppercase select-none dark:text-amber-300">
              {t("underRevision")}
            </span>
          ) : null}
          <span className="inline-flex min-w-0 items-center gap-3">
            {pathLabel} {filePath}
          </span>
          {isAdvanced && <AdvancedMarker className="-ml-1" />}
        </div>

        <div className="flex flex-col gap-3 sm:mt-2 sm:gap-4">{children}</div>
      </div>

      {bannerPath && (
        <ArticleBanner src={getArticleAssetPublicUrl(bannerPath)} alt={bannerAlt || title} />
      )}
    </header>
  )
}

interface ArticleMetadataAnonymousProps {
  title: string
  canonicalUrl: string
  attributionDate?: string
  filePath: string
  wordCount: number
  readingTime: number
  isAdvanced?: boolean
  isRevising?: boolean
  bannerPath?: string | null
  bannerAlt?: string
}

export function ArticleMetadataAnonymous({
  title,
  canonicalUrl,
  attributionDate,
  filePath,
  wordCount,
  readingTime,
  isAdvanced,
  isRevising,
  bannerPath,
  bannerAlt,
}: ArticleMetadataAnonymousProps) {
  const t = useTranslations("ArticleMeta")

  return (
    <ArticleMetadataLayout
      title={title}
      filePath={filePath}
      isAdvanced={isAdvanced}
      isRevising={isRevising}
      bannerPath={bannerPath}
      bannerAlt={bannerAlt}
      pathLabel={t("pathLabel")}>
      <dl className="grid grid-cols-1 gap-y-2.5 text-xs md:grid-cols-[auto_minmax(0,1fr)] md:items-baseline md:gap-x-4 md:gap-y-2">
        <dt className="text-tech-main/55">{t("wordCount")}</dt>
        <dd className="text-tech-main">{wordCount.toLocaleString()}</dd>

        <dt className="text-tech-main/55">{t("estReadTime")}</dt>
        <dd className="text-tech-main">
          {readingTime} {t("minuteUnit")}
        </dd>

        <dt className="text-tech-main/55">{t("reuseLicenseTitle")}</dt>
        <dd>
          <ArticleLicenseNotice
            title={title}
            canonicalUrl={canonicalUrl}
            attributionDate={attributionDate}
          />
        </dd>
      </dl>
    </ArticleMetadataLayout>
  )
}

interface ArticleMetadataFullProps {
  title: string
  author: string
  coAuthors?: string[]
  createdAt: string
  lastModified: string
  canonicalUrl: string
  filePath: string
  wordCount: number
  readingTime: number
  isAdvanced?: boolean
  isRevising?: boolean
  bannerPath?: string | null
  bannerAlt?: string
}

function getAvatarUrl(username: string) {
  return (
    resolveAuthorPersonFromData(ARTICLE_PEOPLE_DATA, username).profile ??
    `https://github.com/${username}.png`
  )
}

function ContributorChip({ handle, isPrimary }: { handle: string; isPrimary: boolean }) {
  return (
    <li>
      <Link
        href={`/authors/${encodeURIComponent(handle)}`}
        className="group/contributor text-tech-main hover:text-tech-main-dark flex min-h-11 items-center gap-1.5 py-0.5 text-xs transition-colors sm:min-h-8">
        <Avatar className="guide-line size-5 shrink-0 border sm:size-6">
          <AvatarImage
            src={getAvatarUrl(handle)}
            alt={handle}
            loading="lazy"
            className="object-cover"
          />
          <AvatarFallback className="text-tech-main/50 bg-transparent font-mono text-xs font-bold tracking-widest uppercase">
            {handle[0]}
          </AvatarFallback>
        </Avatar>
        <span
          className={cn(
            "underline decoration-tech-main/30 underline-offset-4 group-hover/contributor:decoration-tech-main-dark",
            isPrimary && "font-medium text-tech-main-dark",
          )}>
          {handle}
        </span>
      </Link>
    </li>
  )
}

const DEFAULT_CO_AUTHORS: string[] = []

export function ArticleMetadataFull({
  title,
  author,
  coAuthors = DEFAULT_CO_AUTHORS,
  createdAt,
  lastModified,
  canonicalUrl,
  filePath,
  wordCount,
  readingTime,
  isAdvanced,
  isRevising,
  bannerPath,
  bannerAlt,
}: ArticleMetadataFullProps) {
  const t = useTranslations("ArticleMeta")
  const [isCollapsed, setIsCollapsed] = useState(true)
  const detailsId = useId()
  // Prerender-safe timestamp: absolute date in server HTML ("now" would make
  // the segment dynamic under cacheComponents), upgraded to relative on mount.
  const isMounted = useMounted()
  const lastEditedLabel = isMounted
    ? formatRelativeTime(lastModified)
    : formatAbsoluteTime(lastModified, false)
  // Preserve byline order while removing handles repeated across author sources.
  const allContributors = useMemo(() => [...new Set([author, ...coAuthors])], [author, coAuthors])

  const toggleCollapsed = useCallback(() => {
    setIsCollapsed((current) => !current)
  }, [])

  const collapseButton = useMemo(
    () => (
      <IconButton
        type="button"
        className="md:size-8"
        onClick={toggleCollapsed}
        aria-expanded={!isCollapsed}
        aria-controls={detailsId}
        aria-label={isCollapsed ? t("expandMetadata") : t("collapseMetadata")}
        label={isCollapsed ? t("expandMetadata") : t("collapseMetadata")}>
        <span className="t-acc-chevron" aria-hidden="true">
          <ChevronDown className="size-4" />
        </span>
      </IconButton>
    ),
    [toggleCollapsed, isCollapsed, detailsId, t],
  )

  return (
    <ArticleMetadataLayout
      title={title}
      filePath={filePath}
      isAdvanced={isAdvanced}
      isRevising={isRevising}
      bannerPath={bannerPath}
      bannerAlt={bannerAlt}
      pathLabel={t("pathLabel")}>
      <div className="t-acc flex flex-col" data-open={!isCollapsed}>
        <div className="flex items-center gap-3">
          <div className="text-tech-main/65 flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <Link
                href={`/authors/${encodeURIComponent(author)}`}
                className="text-tech-main decoration-tech-main/30 underline underline-offset-4">
                {author}
              </Link>
              {coAuthors.length > 0 && (
                <Badge variant="ghost" className="text-tech-main/50 px-0">
                  +{coAuthors.length}
                </Badge>
              )}
            </span>
            <Separator orientation="vertical" className="bg-tech-main/35 h-3" />
            <span>
              {t("wordCount")} {wordCount.toLocaleString()}
            </span>
            <Separator orientation="vertical" className="bg-tech-main/35 h-3" />
            <span>
              {t("estReadTime")} {readingTime} {t("minuteUnit")}
            </span>
            <Separator orientation="vertical" className="bg-tech-main/35 h-3" />
            <span>
              {t("lastEdited")} {lastEditedLabel}
            </span>
          </div>
          {collapseButton}
        </div>

        <div
          id={detailsId}
          aria-hidden={isCollapsed}
          inert={isCollapsed ? true : undefined}
          className="t-acc-panel">
          <div className="t-acc-panel-inner min-h-0">
            <div className="guide-line mt-3 border-t pt-3">
              <dl className="grid grid-cols-1 gap-y-2.5 text-xs md:grid-cols-[auto_minmax(0,1fr)] md:items-baseline md:gap-x-4 md:gap-y-2">
                <dt className="text-tech-main/55">{t("contributorsLabel")}</dt>
                <dd>
                  <ul className="flex flex-wrap items-center gap-x-4">
                    {allContributors.map((contributor, index) => (
                      <ContributorChip
                        key={contributor}
                        handle={contributor}
                        isPrimary={index === 0}
                      />
                    ))}
                  </ul>
                </dd>

                <dt className="text-tech-main/55">{t("created")}</dt>
                <dd className="text-tech-main">
                  <time dateTime={createdAt}>{formatAbsoluteTime(createdAt, false)}</time>
                </dd>

                <dt className="text-tech-main/55">{t("lastEdited")}</dt>
                <dd className="text-tech-main">
                  <time dateTime={lastModified}>{formatAbsoluteTime(lastModified, false)}</time>
                </dd>

                <dt className="text-tech-main/55">{t("urlLabel")}</dt>
                <dd className="flex min-w-0 items-center gap-2">
                  <code className="guide-line bg-tech-accent/10 min-w-0 flex-1 truncate border px-1.5 py-0.5">
                    {canonicalUrl}
                  </code>
                  <CopyButton
                    getValue={() => canonicalUrl}
                    label={t("copyButton")}
                    copiedLabel={t("copiedButton")}
                    failedLabel={t("copyFailed")}
                  />
                </dd>

                <dt className="text-tech-main/55">{t("reuseLicenseTitle")}</dt>
                <dd>
                  <ArticleLicenseNotice
                    title={title}
                    canonicalUrl={canonicalUrl}
                    attributionDate={lastModified || createdAt}
                    authors={allContributors}
                  />
                </dd>
              </dl>
            </div>
          </div>
        </div>
      </div>
    </ArticleMetadataLayout>
  )
}

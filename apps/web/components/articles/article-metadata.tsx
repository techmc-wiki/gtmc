"use client"

import { resolveAuthorPersonFromData } from "@gtmc/preprocess/articles/people"
import { ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import Image from "next/image"
import { useState } from "react"

import { AdvancedMarker } from "@/components/articles/advanced-marker"
import { MediaViewer } from "@/components/markdown/media-viewer"
import { CopyButton } from "@/components/ui/copy-button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/shadcn/avatar"
import { Badge } from "@/components/ui/shadcn/badge"
import { useMounted } from "@/hooks/use-mounted"
import { Link } from "@/i18n/navigation"
import { ARTICLE_PEOPLE_DATA } from "@/lib/articles/people-data"
import { getArticleAssetPublicUrl } from "@/lib/articles/url"
import { cn } from "@/lib/cn"
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format-time"

interface ArticleMetadataProps {
  title: string
  canonicalUrl: string
  filePath: string
  wordCount: number
  readingTime: number
  author?: string
  coAuthors?: string[]
  createdAt?: string
  lastModified?: string
  isAdvanced?: boolean
  isRevising?: boolean
  bannerPath?: string | null
  bannerAlt?: string
}

const EMPTY_AUTHORS: string[] = []

function ArticleBanner({ src, alt }: { src: string; alt: string }) {
  const t = useTranslations("CommonA11y")
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading")

  return (
    <figure className="border-border-strong bg-overlay/60 mb-8 border">
      {status !== "error" && (
        <div
          className={`t-skel relative aspect-21/9 w-full overflow-hidden ${status === "loaded" ? "is-revealed" : ""}`}
          aria-busy={status === "loading"}>
          <div className="t-skel-skeleton is-pulsing pointer-events-none" aria-hidden="true">
            <div className="bg-accent/20 size-full" />
          </div>
          <MediaViewer
            title={alt}
            trigger={
              <button
                type="button"
                disabled={status !== "loaded"}
                aria-label={t("viewImage", { alt })}
                className="t-skel-content focus-visible:outline-info size-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] disabled:cursor-default">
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
      <figcaption className="border-border text-muted-foreground border-t px-3 py-2 text-sm">
        {alt}
      </figcaption>
    </figure>
  )
}

function ArticleLicenseNotice({
  title,
  canonicalUrl,
  attributionDate,
  authors = EMPTY_AUTHORS,
}: {
  title: string
  canonicalUrl: string
  attributionDate?: string
  authors?: string[]
}) {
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
        className="decoration-foreground/30 hover:text-foreground hover:decoration-foreground underline underline-offset-4 transition-colors">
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

function getAvatarUrl(username: string) {
  return (
    resolveAuthorPersonFromData(ARTICLE_PEOPLE_DATA, username).profile ??
    `https://github.com/${username}.png`
  )
}

function ContributorLink({ handle, isPrimary }: { handle: string; isPrimary: boolean }) {
  return (
    <li>
      <Link
        href={`/authors/${encodeURIComponent(handle)}`}
        className="group/contributor text-muted-foreground hover:text-foreground flex min-h-11 items-center gap-1.5 py-0.5 text-xs transition-colors sm:min-h-8">
        <Avatar className="guide-line size-5 shrink-0 border sm:size-6">
          <AvatarImage
            src={getAvatarUrl(handle)}
            alt={handle}
            loading="lazy"
            className="object-cover"
          />
          <AvatarFallback className="text-muted-foreground bg-transparent font-mono text-xs font-bold tracking-widest uppercase">
            {handle[0]}
          </AvatarFallback>
        </Avatar>
        <span
          className={cn(
            "underline decoration-foreground/30 underline-offset-4 group-hover/contributor:decoration-foreground",
            isPrimary && "font-medium text-foreground",
          )}>
          {handle}
        </span>
      </Link>
    </li>
  )
}

export function ArticleMetadata({
  title,
  canonicalUrl,
  filePath,
  wordCount,
  readingTime,
  author,
  coAuthors = EMPTY_AUTHORS,
  createdAt,
  lastModified,
  isAdvanced,
  isRevising,
  bannerPath,
  bannerAlt,
}: ArticleMetadataProps) {
  const t = useTranslations("ArticleMeta")
  // Prerender-safe timestamp: absolute date in server HTML ("now" would make
  // the segment dynamic under cacheComponents), upgraded to relative on mount.
  const isMounted = useMounted()
  const lastEditedLabel = lastModified
    ? isMounted
      ? formatRelativeTime(lastModified)
      : formatAbsoluteTime(lastModified, false)
    : null
  // Attribution requires a named author and both dates, matching the frontmatter
  // contract; otherwise the page stays anonymous even when co-authors exist.
  const byline = author && createdAt && lastModified ? { author, createdAt, lastModified } : null
  const contributors = author ? [...new Set([author, ...coAuthors])] : EMPTY_AUTHORS

  return (
    <header>
      <div className="guide-line bg-overlay/80 text-muted-foreground relative mb-5 border p-3 font-mono text-xs sm:mb-6">
        <div className="text-muted-foreground hidden flex-wrap items-center gap-x-3 gap-y-2 sm:flex">
          {isRevising ? (
            <span className="border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-xs font-bold tracking-widest text-amber-700 uppercase select-none dark:text-amber-300">
              {t("underRevision")}
            </span>
          ) : null}
          <span className="inline-flex min-w-0 items-center gap-3">
            {t("pathLabel")} <span className="break-all">{filePath}</span>
          </span>
          {isAdvanced && <AdvancedMarker className="-ml-1" />}
        </div>

        <div className="flex flex-col gap-3 sm:mt-2 sm:gap-4">
          {byline ? (
            <details className="group">
              <summary className="group/summary flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                <span className="text-muted-foreground flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <Link
                      href={`/authors/${encodeURIComponent(byline.author)}`}
                      className="text-muted-foreground decoration-foreground/30 underline underline-offset-4">
                      {byline.author}
                    </Link>
                    {coAuthors.length > 0 && (
                      <Badge variant="ghost" className="text-muted-foreground px-0">
                        +{coAuthors.length}
                      </Badge>
                    )}
                  </span>
                  <span aria-hidden="true" className="bg-foreground/35 h-3 w-px shrink-0" />
                  <span>
                    {t("wordCount")} {wordCount.toLocaleString()}
                  </span>
                  <span aria-hidden="true" className="bg-foreground/35 h-3 w-px shrink-0" />
                  <span>
                    {t("estReadTime")} {readingTime} {t("minuteUnit")}
                  </span>
                  <span aria-hidden="true" className="bg-foreground/35 h-3 w-px shrink-0" />
                  <span>
                    {t("lastEdited")} {lastEditedLabel}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="text-muted-foreground group-hover/summary:bg-accent inline-flex size-9 shrink-0 items-center justify-center rounded-none transition-colors md:size-8">
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                </span>
                <span className="sr-only group-open:hidden">{t("expandMetadata")}</span>
                <span className="sr-only hidden group-open:inline">{t("collapseMetadata")}</span>
              </summary>

              <div className="guide-line mt-3 border-t pt-3">
                <dl className="grid grid-cols-1 gap-y-2.5 text-xs md:grid-cols-[auto_minmax(0,1fr)] md:items-baseline md:gap-x-4 md:gap-y-2">
                  <dt className="text-muted-foreground">{t("contributorsLabel")}</dt>
                  <dd>
                    <ul className="flex flex-wrap items-center gap-x-4">
                      {contributors.map((contributor, index) => (
                        <ContributorLink
                          key={contributor}
                          handle={contributor}
                          isPrimary={index === 0}
                        />
                      ))}
                    </ul>
                  </dd>

                  <dt className="text-muted-foreground">{t("created")}</dt>
                  <dd className="text-muted-foreground">
                    <time dateTime={byline.createdAt}>
                      {formatAbsoluteTime(byline.createdAt, false)}
                    </time>
                  </dd>

                  <dt className="text-muted-foreground">{t("lastEdited")}</dt>
                  <dd className="text-muted-foreground">
                    <time dateTime={byline.lastModified}>
                      {formatAbsoluteTime(byline.lastModified, false)}
                    </time>
                  </dd>

                  <dt className="text-muted-foreground">{t("urlLabel")}</dt>
                  <dd className="flex min-w-0 items-center gap-2">
                    <code className="guide-line bg-accent/10 min-w-0 flex-1 truncate border px-1.5 py-0.5">
                      {canonicalUrl}
                    </code>
                    <CopyButton
                      getValue={() => canonicalUrl}
                      label={t("copyButton")}
                      copiedLabel={t("copiedButton")}
                      failedLabel={t("copyFailed")}
                    />
                  </dd>

                  <dt className="text-muted-foreground">{t("reuseLicenseTitle")}</dt>
                  <dd>
                    <ArticleLicenseNotice
                      title={title}
                      canonicalUrl={canonicalUrl}
                      attributionDate={lastModified || createdAt}
                      authors={contributors}
                    />
                  </dd>
                </dl>
              </div>
            </details>
          ) : (
            <dl className="grid grid-cols-1 gap-y-2.5 text-xs md:grid-cols-[auto_minmax(0,1fr)] md:items-baseline md:gap-x-4 md:gap-y-2">
              <dt className="text-muted-foreground">{t("wordCount")}</dt>
              <dd className="text-muted-foreground">{wordCount.toLocaleString()}</dd>

              <dt className="text-muted-foreground">{t("estReadTime")}</dt>
              <dd className="text-muted-foreground">
                {readingTime} {t("minuteUnit")}
              </dd>

              <dt className="text-muted-foreground">{t("reuseLicenseTitle")}</dt>
              <dd>
                <ArticleLicenseNotice
                  title={title}
                  canonicalUrl={canonicalUrl}
                  attributionDate={lastModified || createdAt}
                />
              </dd>
            </dl>
          )}
        </div>
      </div>

      {bannerPath ? (
        <ArticleBanner src={getArticleAssetPublicUrl(bannerPath)} alt={bannerAlt || title} />
      ) : null}
    </header>
  )
}

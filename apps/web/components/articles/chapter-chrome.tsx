import { ChevronRight } from "lucide-react"
import Link from "next/link"

import { ArticleLinkLabel } from "@/components/articles/article-link-label"
import { articleUrl } from "@/lib/articles/url"

interface BreadcrumbChapter {
  slug: string
  title: string
}

interface RunningHeadProps {
  chapters: BreadcrumbChapter[]
  locale: string
  chapterIndex?: number
  chapterIsAppendix?: boolean
  isPreface?: boolean
}

function formatChapterLabel(
  index: number | undefined,
  isAppendix: boolean | undefined,
  isPreface: boolean | undefined,
): string | null {
  if (isPreface) return "00"
  if (index === undefined || index < 0) return null
  if (isAppendix) {
    if (index < 1 || index > 26) return null
    return String.fromCharCode(64 + index)
  }
  return String(index).padStart(2, "0")
}

export function RunningHead({
  chapters,
  locale,
  chapterIndex,
  chapterIsAppendix,
  isPreface,
}: RunningHeadProps) {
  const label = formatChapterLabel(chapterIndex, chapterIsAppendix, isPreface)

  return (
    <nav
      aria-label="Chapter"
      className="mb-4 flex flex-wrap items-center gap-2 font-mono text-xs tracking-[0.15em] uppercase">
      {label ? (
        <span className="bg-info text-info-foreground inline-flex h-5 items-center px-1.5 text-xs font-bold tracking-wider">
          {chapterIsAppendix ? "APP" : "CH"} {label}
        </span>
      ) : chapterIsAppendix ? (
        <span className="bg-info text-info-foreground inline-flex h-5 items-center px-1.5 text-xs font-bold tracking-wider">
          APP
        </span>
      ) : null}
      {chapters.map((chapter, index) => (
        <span key={chapter.slug} className="contents">
          <Link
            href={`/${locale}${articleUrl(chapter.slug)}`}
            className="text-muted-foreground hover:text-foreground hover:decoration-foreground/40 focus-visible:outline-foreground min-w-0 break-words transition-colors hover:underline hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">
            <ArticleLinkLabel>{chapter.title}</ArticleLinkLabel>
          </Link>
          {index < chapters.length - 1 && (
            <ChevronRight aria-hidden="true" className="text-muted-foreground size-3 shrink-0" />
          )}
        </span>
      ))}
    </nav>
  )
}

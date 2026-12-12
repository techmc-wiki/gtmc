import { ArrowLeft, ArrowRight } from "lucide-react"
import Link from "next/link"

import { articleUrl } from "@/lib/articles/url"
import { cn } from "@/lib/cn"

import { Separator } from "../ui/shadcn/separator"

interface ArticleInfo {
  slug: string
  title: string
  isCrossFolder: boolean
  chapterTitle?: string
}

interface ArticleNavigationProps {
  locale: string
  nextLabel: string
  prev: ArticleInfo | null
  prevLabel: string
  next: ArticleInfo | null
}

interface ArticleNavigationLinkProps {
  article: ArticleInfo
  className?: string
  direction: "prev" | "next"
  label: string
  locale: string
}

function ArticleNavigationLink({
  article,
  className,
  direction,
  label,
  locale,
}: ArticleNavigationLinkProps) {
  const isNext = direction === "next"
  const ArrowIcon = isNext ? ArrowRight : ArrowLeft

  return (
    <Link
      href={`/${locale}${articleUrl(article.slug)}`}
      className={cn(
        "group flex min-h-20 min-w-0 flex-col justify-center gap-2 px-6 py-5 transition-colors sm:px-8",
        "hover:bg-foreground/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground focus:outline-none",
        isNext && "sm:items-end sm:text-right",
        className,
      )}>
      <span className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
        <span>{label}</span>
        {article.isCrossFolder && article.chapterTitle ? (
          <>
            <Separator orientation="vertical" className="h-3" />
            <span className="break-words">{article.chapterTitle}</span>
          </>
        ) : null}
      </span>

      <span className={cn("flex min-w-0 items-start gap-2", isNext && "sm:flex-row-reverse")}>
        <ArrowIcon
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            isNext ? "group-hover:translate-x-0.5" : "group-hover:-translate-x-0.5",
          )}
        />
        <span className="text-foreground min-w-0 text-base font-medium break-words">
          {article.title}
        </span>
      </span>
    </Link>
  )
}

export function ArticleNavigation({
  locale,
  nextLabel,
  prev,
  prevLabel,
  next,
}: ArticleNavigationProps) {
  const navigationLabel = [prev && prevLabel, next && nextLabel].filter(Boolean).join(", ")

  // Negative margins cancel the article card's p-6/sm:p-8 so the rule and hover
  // rows reach its edges while the content keeps its alignment.
  return (
    <nav aria-label={navigationLabel} className="border-border -mx-6 mt-16 border-t sm:-mx-8">
      <div
        className={cn(
          "grid grid-cols-1 sm:grid-cols-2",
          prev && next && "divide-y divide-border sm:divide-x sm:divide-y-0",
        )}>
        {prev && (
          <ArticleNavigationLink
            article={prev}
            direction="prev"
            label={prevLabel}
            locale={locale}
          />
        )}

        {next && (
          <ArticleNavigationLink
            article={next}
            className={prev ? undefined : "sm:col-start-2"}
            direction="next"
            label={nextLabel}
            locale={locale}
          />
        )}
      </div>
    </nav>
  )
}

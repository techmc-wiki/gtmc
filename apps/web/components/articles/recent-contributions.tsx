import { ArrowRight, ArrowUpRight } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { getTranslations } from "next-intl/server"

import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Skeleton } from "@/components/ui/shadcn/skeleton"
import { Link } from "@/i18n/navigation"
import { type Contribution, getRecentContributions } from "@/lib/articles/recent-contributions"

const statusVariants = {
  open: "in-progress",
  draft: "neutral",
  merged: "success",
  closed: "neutral",
} as const

interface RecentContributionsProps {
  locale: string
  login: string | null
  /** In-page link to the GitHub lists, for when the search cannot be shown. */
  fallbackHref: string
}

export async function RecentContributions({
  locale,
  login,
  fallbackHref,
}: RecentContributionsProps) {
  const [recent, t] = await Promise.all([
    login ? getRecentContributions(login) : null,
    getTranslations({ locale, namespace: "Contributions" }),
  ])

  if (!recent) {
    return (
      <div className="border-warning/40 bg-warning/10 mt-4 border-l-2 p-4">
        <p className="type-body text-foreground text-pretty">{t("recentUnavailable")}</p>
        <a
          href={fallbackHref}
          className="focus-ring type-ui text-foreground hover:text-info inline-flex min-h-11 items-center underline underline-offset-4 transition-colors">
          {t("recentFallback")}
        </a>
      </div>
    )
  }
  if (recent.items.length === 0) {
    return <p className="type-body text-muted-foreground py-6 text-pretty">{t("recentEmpty")}</p>
  }

  return (
    <>
      {!recent.reviewsKnown && (
        <p className="type-ui text-muted-foreground mt-3">{t("reviewsUnknown")}</p>
      )}
      <ul className="divide-border divide-y">
        {recent.items.map((contribution) => (
          <ContributionRow key={contribution.url} contribution={contribution} />
        ))}
      </ul>
    </>
  )
}

function ContributionRow({ contribution }: { contribution: Contribution }) {
  const t = useTranslations("Contributions")
  const format = useFormatter()
  const { kind, number, title, status, changesRequested, updatedAt, url, editorUrl } = contribution
  const active = status === "open" || status === "draft"
  const date = format.dateTime(new Date(updatedAt), { dateStyle: "medium" })
  const target = `#${number} ${title}`

  return (
    <li className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
      <div className="min-w-0 space-y-2">
        <h3 className="type-body text-foreground font-medium wrap-anywhere">
          <bdi>{title}</bdi>
        </h3>
        <div className="type-ui text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex flex-wrap gap-2">
            {!(changesRequested && status === "open") && (
              <Badge variant={statusVariants[status]}>{t(`status.${status}`)}</Badge>
            )}
            {changesRequested && <Badge variant="pending">{t("status.changesRequested")}</Badge>}
          </span>
          <span>{t(`kind.${kind}`, { number })}</span>
          <time dateTime={updatedAt}>{t("updatedAt", { date })}</time>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
        {active && (
          <Button
            size="sm"
            variant="outline"
            className="min-h-11"
            render={
              <a
                href={editorUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${t("resume")} ${target}`}
              />
            }>
            {t("resume")}
            <ArrowUpRight aria-hidden="true" />
          </Button>
        )}
        {active && kind === "article" && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-11"
            render={<Link href={`/preview/pr/${number}`} prefetch={false} />}>
            {t("openPreview")} <span className="sr-only">{target}</span>
            <ArrowRight aria-hidden="true" />
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="min-h-11"
          render={
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("discuss")} ${target}`}
            />
          }>
          {t("discuss")}
          <ArrowUpRight aria-hidden="true" />
        </Button>
      </div>
    </li>
  )
}

export function RecentContributionsFallback({ label }: { label: string }) {
  return (
    <div className="divide-border divide-y">
      <output className="sr-only">{label}</output>
      {[0, 1, 2].map((row) => (
        <div key={row} aria-hidden="true" className="space-y-3 py-4">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      ))}
    </div>
  )
}

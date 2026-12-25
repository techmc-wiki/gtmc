import { ArrowRight, ArrowUpRight, GitFork, GitPullRequest } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { Suspense, type ReactNode } from "react"

import {
  RecentContributions,
  RecentContributionsFallback,
} from "@/components/articles/recent-contributions"
import { PrLookup } from "@/components/preview/pr-lookup"
import { PageHeader, SectionTitle } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Link } from "@/i18n/navigation"
import {
  ARTICLES_GITHUB_DEV_URL,
  ARTICLES_GITHUB_URL,
  ARTICLES_REPOSITORY,
} from "@/lib/articles/source"
import { guardUser } from "@/lib/auth/guards"
import { GLOSSARY_GITHUB_URL, GLOSSARY_REPOSITORY } from "@/lib/glossary/source"

interface ContributionsPageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: ContributionsPageProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Contributions" })
  return { title: t("pageTitle"), robots: { index: false, follow: false } }
}

const cellClass = "flex min-w-0 flex-col px-4 py-6 sm:p-6 lg:p-8"
const headingClass = "type-section text-foreground text-balance"
const bodyClass = "type-body text-muted-foreground mt-3 text-pretty"
const secondaryLinkClass =
  "focus-ring type-ui text-foreground hover:text-info flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 transition-colors"

function renderKey(chunks: ReactNode) {
  return <Kbd className="text-foreground">{chunks}</Kbd>
}

export default async function ContributionsPage({ params }: ContributionsPageProps) {
  const { locale } = await params
  const [{ user }, t] = await Promise.all([
    guardUser(locale, `/${locale}/contributions`),
    getTranslations({ locale, namespace: "Contributions" }),
  ])
  const { githubLogin } = user
  const query = new URLSearchParams({
    q: `is:pr author:${githubLogin ?? "@me"} sort:updated-desc`,
  })
  const destinations = [
    {
      href: `${ARTICLES_GITHUB_URL}/pulls?${query}`,
      icon: GitPullRequest,
      label: t("articlePrs"),
      location: ARTICLES_REPOSITORY,
    },
    {
      href: `${GLOSSARY_GITHUB_URL}/pulls?${query}`,
      icon: GitPullRequest,
      label: t("glossaryPrs"),
      location: GLOSSARY_REPOSITORY,
    },
  ]
  if (githubLogin) {
    destinations.push({
      href: `https://github.com/${encodeURIComponent(githubLogin)}?tab=repositories&type=fork`,
      icon: GitFork,
      label: t("forks"),
      location: githubLogin,
    })
  }

  return (
    <div className="page-container">
      <PageHeader title={t("pageTitle")} />
      <Card className="border-t-info flex flex-col gap-4 border-t-2 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="min-w-0">
          <h2 className={headingClass}>{t("guideTitle")}</h2>
          <p className={bodyClass}>{t("guideBody")}</p>
        </div>
        <Button
          className="sm:self-start lg:self-auto"
          render={<Link href="/preview/pr#contribute" />}>
          {t("guide")}
          <ArrowRight aria-hidden="true" />
        </Button>
      </Card>

      <section>
        <SectionTitle className="mb-0">{t("recentTitle")}</SectionTitle>
        <Suspense fallback={<RecentContributionsFallback label={t("recentLoading")} />}>
          <RecentContributions
            locale={locale}
            login={githubLogin}
            fallbackHref="#continue-on-github"
          />
        </Suspense>
        <p className="border-border type-ui text-muted-foreground border-t pt-3 text-pretty">
          {t("uncommittedWork")}
        </p>
      </section>

      <Card className="grid p-0 sm:p-0 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section
          className={`${cellClass} bg-info/10 relative isolate overflow-hidden border-b lg:min-h-72 lg:border-r`}>
          <span
            aria-hidden="true"
            className="text-info/20 pointer-events-none absolute right-8 -bottom-8 -z-10 hidden font-serif text-[12rem] leading-none select-none md:block xl:text-[16rem]">
            ¶
          </span>
          <h2 className={headingClass}>{t("writeTitle")}</h2>
          <p className="type-body text-foreground mt-3 max-w-md text-pretty">{t("writeBody")}</p>
          <div className="mt-auto pt-6">
            <Button
              className="w-full sm:min-h-13 sm:w-auto"
              render={
                <a
                  href={ARTICLES_GITHUB_DEV_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("openEditor")}
                />
              }>
              {t("openEditor")}
              <ArrowUpRight aria-hidden="true" />
            </Button>
          </div>
        </section>

        <section className={`${cellClass} border-b`}>
          <h2 className={headingClass}>{t("previewTitle")}</h2>
          <p className={bodyClass}>{t("previewBody")}</p>
          <div className="mt-auto space-y-3 pt-6">
            <PrLookup locale={locale} variant="outline" />
            <Link href="/preview/pr#local-preview" className={secondaryLinkClass}>
              {t("localPreview")}
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </div>
        </section>

        <section
          id="continue-on-github"
          className={`${cellClass} scroll-mt-[calc(var(--site-header-height)+1rem)] border-b lg:border-r lg:border-b-0`}>
          <h2 className={headingClass}>{t("githubTitle")}</h2>
          {/* The shortcut needs a keyboard, so phones go straight to the links. */}
          <p className={`${bodyClass} hidden sm:block`}>
            {t.rich("githubHint", { kbd: renderKey })}
          </p>
          <ul className="divide-border mt-4 divide-y border-y">
            {destinations.map(({ href, icon: Icon, label, location }) => (
              <li key={href}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring text-foreground hover:text-info flex min-h-14 items-center gap-3 py-2 transition-colors">
                  <Icon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
                  <span className="flex min-w-0 flex-1 flex-col gap-x-4 sm:flex-row sm:items-center sm:justify-between">
                    <span className="type-ui font-medium">{label}</span>
                    <span className="mono-label text-muted-foreground wrap-anywhere" translate="no">
                      {location}
                    </span>
                  </span>
                  <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className={cellClass}>
          <h2 className={headingClass}>{t("glossaryTitle")}</h2>
          <p className={bodyClass}>{t("glossaryBody")}</p>
          <div className="mt-auto flex flex-col gap-3 pt-6 sm:items-start">
            <Button
              variant="outline"
              className="w-full sm:min-h-13 sm:w-auto"
              render={<Link href="/glossary/edit" />}>
              {t("editGlossary")}
              <ArrowRight aria-hidden="true" />
            </Button>
            <Link href="/glossary/edit?mode=spreadsheet" className={secondaryLinkClass}>
              {t("spreadsheet")}
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </div>
        </section>
      </Card>
    </div>
  )
}

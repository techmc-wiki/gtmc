import { ArrowRight, ArrowUpRight, GitFork, GitPullRequest } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import type { ReactNode } from "react"

import { PageHeader } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { Input } from "@/components/ui/shadcn/input"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Label } from "@/components/ui/shadcn/label"
import { Link } from "@/i18n/navigation"
import {
  ARTICLES_GITHUB_DEV_URL,
  ARTICLES_GITHUB_URL,
  ARTICLES_REPOSITORY,
} from "@/lib/articles/source"
import { guardUser } from "@/lib/auth/guards"
import { GLOSSARY_EDIT_URL, GLOSSARY_GITHUB_URL, GLOSSARY_REPOSITORY } from "@/lib/glossary/source"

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

function renderKey(chunks: ReactNode) {
  return <Kbd className="text-foreground">{chunks}</Kbd>
}

export default async function ContributionsPage({ params }: ContributionsPageProps) {
  const { locale } = await params
  const [{ user }, t] = await Promise.all([
    guardUser(locale, `/${locale}/draft`),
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
          <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-2 pt-6">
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
            <Link
              href="/preview/pr#contribute"
              className="focus-ring type-ui text-foreground hover:text-info inline-flex min-h-11 items-center gap-2 underline underline-offset-4 transition-colors">
              {t("guide")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </section>

        <section className={`${cellClass} border-b`}>
          <h2 className={headingClass}>{t("previewTitle")}</h2>
          <p className={bodyClass}>{t("previewBody")}</p>
          <form action={`/${locale}/preview/pr`} method="get" className="mt-auto pt-6">
            <Label htmlFor="pr-number" className="text-foreground mb-2">
              {t("previewLabel")}
            </Label>
            <div className="flex gap-3">
              <Input
                id="pr-number"
                name="number"
                autoComplete="off"
                autoCapitalize="off"
                enterKeyHint="go"
                spellCheck={false}
                placeholder="#42"
                required
              />
              <Button type="submit" variant="outline">
                {t("openPreview")}
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </form>
        </section>

        <section className={`${cellClass} border-b lg:border-r lg:border-b-0`}>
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
          <div className="mt-auto pt-6">
            {process.env.DRAFT_BLOB_STORE_ID ? (
              <Button
                variant="outline"
                className="w-full sm:min-h-13 sm:w-auto"
                render={<Link href="/glossary/edit/new" />}>
                {t("editGlossary")}
                <ArrowRight aria-hidden="true" />
              </Button>
            ) : (
              <Button
                variant="outline"
                className="w-full sm:min-h-13 sm:w-auto"
                render={
                  <a
                    href={GLOSSARY_EDIT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t("editGlossary")}
                  />
                }>
                {t("editGlossary")}
                <ArrowUpRight aria-hidden="true" />
              </Button>
            )}
          </div>
        </section>
      </Card>
    </div>
  )
}

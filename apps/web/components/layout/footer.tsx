import { type ArticleLocale } from "@gtmc/preprocess/articles/types"
import { ArrowRight, ArrowUpRight } from "lucide-react"
import { getLocale, getTranslations } from "next-intl/server"
import { Suspense, type ReactNode } from "react"

import { FooterWordmarkLazy } from "@/components/layout/footer-wordmark-lazy"
import { LanguageSwitcher } from "@/components/layout/language-switcher"
import { Logo } from "@/components/layout/logo"
import { Separator } from "@/components/ui/shadcn/separator"
import { Link } from "@/i18n/navigation"
import { ARTICLES_GITHUB_DEV_URL } from "@/lib/articles/github-dev"
import { getManifestStats } from "@/lib/articles/manifest"
import { articleUrl } from "@/lib/articles/url"

interface FooterSectionProps {
  label: string
  children: ReactNode
}

function FooterSection({ label, children }: FooterSectionProps) {
  return (
    <nav aria-label={label}>
      <h3 className="section-label">{label}</h3>
      <ul className="mt-3 flex flex-col gap-2">{children}</ul>
    </nav>
  )
}

interface FooterLinkItem {
  href: string
  label: string
  external?: boolean
}

function FooterLink({ href, label, external }: FooterLinkItem) {
  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="footer-link text-muted-foreground inline-flex items-center gap-1 text-sm">
        {label}
        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
      </a>
    )
  }
  return (
    <Link href={href} className="footer-link text-muted-foreground text-sm">
      {label}
    </Link>
  )
}

interface RecordRowProps {
  term: string
  value: ReactNode
}

const revisedDateFormatters: Record<string, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "long",
  }),
  zh: new Intl.DateTimeFormat("zh", {
    year: "numeric",
    month: "long",
  }),
}

function RecordRow({ term, value }: RecordRowProps) {
  return (
    <div className="border-border flex items-baseline justify-between gap-4 border-b py-2">
      <dt className="text-muted-foreground text-xs tracking-[0.12em] uppercase">{term}</dt>
      <dd className="text-foreground font-mono text-sm wrap-break-word tabular-nums">{value}</dd>
    </div>
  )
}

export default async function Footer() {
  const locale = (await getLocale()) as ArticleLocale
  const t = await getTranslations({ locale, namespace: "Footer" })
  const stats = getManifestStats(locale)
  const startYear = 2024
  const currentYear = stats.lastRevision ? Number(stats.lastRevision.slice(0, 4)) : startYear
  const revised = stats.lastRevision
    ? (revisedDateFormatters[locale] ?? revisedDateFormatters.en).format(
        new Date(stats.lastRevision),
      )
    : null
  const buildSha = process.env.NEXT_PUBLIC_BUILD_SHA

  // The index groups the community, contribution, and source destinations;
  // reading routes live in the top nav, so they are not repeated here.
  const sections: Array<{ label: string; links: FooterLinkItem[] }> = [
    {
      label: t("sectionCommunity"),
      links: [
        { href: "/about", label: t("linkAbout") },
        { href: "/authors", label: t("linkAuthors") },
        {
          href: "https://github.com/techmc-wiki",
          label: t("linkTeam"),
          external: true,
        },
        {
          href: "https://qm.qq.com/q/IIaL1EnBuY",
          label: t("linkQqGroup"),
          external: true,
        },
      ],
    },
    {
      label: t("sectionContribute"),
      links: [
        { href: ARTICLES_GITHUB_DEV_URL, label: t("linkContribute"), external: true },
        { href: "/preview/pr", label: t("linkPreview") },
        { href: "/draft", label: t("linkDrafts") },
        { href: "/editorial-policy", label: t("linkEditorialPolicy") },
        {
          href: "https://github.com/techmc-wiki/gtmc/issues",
          label: t("linkIssues"),
          external: true,
        },
      ],
    },
    {
      label: t("sectionSource"),
      links: [
        {
          href: "https://github.com/techmc-wiki/gtmc",
          label: t("linkRepository"),
          external: true,
        },
        {
          href: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
          label: "CC BY-NC-SA 4.0",
          external: true,
        },
        {
          href: "https://github.com/techmc-wiki/gtmc/blob/main/LICENSE",
          label: "Apache-2.0",
          external: true,
        },
      ],
    },
  ]

  return (
    <footer
      aria-label="Site information"
      className="border-foreground bg-background relative mt-auto w-full border-t-2 before:pointer-events-none before:absolute before:inset-0 before:z-[-1] before:bg-[radial-gradient(var(--palette-hairline)_1px,transparent_1px)] before:bg-[length:24px_24px] before:opacity-[0.04]">
      <div className="site-frame relative">
        <div className="grid gap-10 py-8 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-7">
            <Logo size="lg" />
            <p className="display-title text-foreground mt-6 text-2xl md:text-4xl">
              Graduate Texts in Minecraft
            </p>
            <p className="text-muted-foreground mt-3 max-w-md text-sm/relaxed">{t("slogan")}</p>
            <p className="mt-4">
              <Link
                href={articleUrl("preface")}
                className="footer-link text-foreground inline-flex items-center gap-1.5 text-sm font-medium">
                {t("linkPreface")}
                <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
              </Link>
            </p>
          </div>

          <div className="guide-line md:col-span-5 md:border-l md:pl-8">
            <dl aria-label={t("recordHeading")}>
              <RecordRow term={t("recordArticles")} value={stats.articleCount} />
              <RecordRow term={t("recordAuthors")} value={stats.authorCount} />
              {revised ? <RecordRow term={t("recordRevised")} value={revised} /> : null}
            </dl>
          </div>
        </div>

        <Separator className="bg-foreground/15" />

        <div className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 sm:grid-cols-3">
          {sections.map((section) => (
            <FooterSection key={section.label} label={section.label}>
              {section.links.map((link) => (
                <li key={`${link.href}-${link.label}`}>
                  <FooterLink {...link} />
                </li>
              ))}
            </FooterSection>
          ))}
        </div>

        <div className="flex flex-col gap-6 pt-10 pb-12 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="text-muted-foreground text-xs/relaxed">{t("disclaimer")}</p>
            <p className="text-muted-foreground text-xs/relaxed">{t("attribution")}</p>
            <p className="text-muted-foreground text-xs/relaxed">
              <a
                href="https://rareui.com"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link inline-flex items-center gap-1">
                {t("rareUiCredit")}
                <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
              </a>
            </p>
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs/relaxed">
              <a
                href="https://modrinth.com/resourcepack/xk-redstone-display"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link inline-flex items-center gap-1">
                {t("redstoneDisplayCredit")}
                <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
              </a>
              <a
                href="https://creativecommons.org/licenses/by-nc-nd/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-link inline-flex items-center gap-1">
                CC BY-NC-ND 4.0
                <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
              </a>
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 md:items-end">
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span>{t("copyright", { start: startYear, year: currentYear })}</span>
              {buildSha ? (
                <span className="text-muted-foreground font-mono">{buildSha}</span>
              ) : null}
            </p>
            <Suspense fallback={null}>
              <LanguageSwitcher />
            </Suspense>
          </div>
        </div>
      </div>
      <FooterWordmarkLazy />
    </footer>
  )
}

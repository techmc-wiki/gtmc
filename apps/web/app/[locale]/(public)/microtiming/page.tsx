import { ArrowRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { getMicrotimingIndex } from "@/lib/microtiming/microtiming-index.server"
import { publishedMicrotimings } from "@/lib/microtiming/publication-catalog"
import { toAbsoluteUrl } from "@/lib/site-url"

interface MicrotimingPageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: MicrotimingPageProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Microtiming" })
  const canonical = toAbsoluteUrl(`/${locale}/microtiming`)

  return {
    title: t("pageTitle"),
    description: t("pageDescription"),
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl("/en/microtiming"),
        zh: toAbsoluteUrl("/zh/microtiming"),
        "x-default": toAbsoluteUrl("/zh/microtiming"),
      },
    },
    openGraph: {
      title: t("pageTitle"),
      description: t("pageDescription"),
      type: "website",
      url: canonical,
      images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      images: ["/opengraph-image"],
    },
  }
}

export default async function MicrotimingPage({ params }: MicrotimingPageProps) {
  const { locale } = await params
  const [t, playground] = await Promise.all([
    getTranslations({ locale, namespace: "Microtiming" }),
    getTranslations({ locale, namespace: "MicrotimingPlayground" }),
  ])
  const microtimings = publishedMicrotimings(getMicrotimingIndex())

  return (
    <div className="page-container-pb">
      <PageHeader
        title={t("pageTitle")}
        topMargin
        action={
          <Button render={<Link href="/microtiming/playground" />}>
            {playground("open")}
            <ArrowRight aria-hidden />
          </Button>
        }
      />

      <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
        {t("pageDescription")}
      </p>

      {microtimings.length === 0 ? (
        <p className="text-muted-foreground font-mono text-sm">{t("empty")}</p>
      ) : (
        <>
          <p className="text-muted-foreground font-mono text-xs tracking-[0.08em] uppercase">
            {t("sceneCount", { count: microtimings.length })}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {microtimings.map((microtiming) => (
              <li key={microtiming.repoPath} className="min-w-0">
                <Link
                  href={microtiming.href}
                  className="group border-border bg-overlay hover:border-border-strong focus-visible:border-border-strong flex h-full flex-col gap-3 border p-4 transition-colors outline-none">
                  <span className="text-foreground text-base font-medium">{microtiming.title}</span>
                  <span className="text-muted-foreground truncate font-mono text-xs">
                    {microtiming.repoPath}
                  </span>
                  <span className="text-info mt-auto flex items-center gap-1.5 font-mono text-xs tracking-[0.06em] uppercase">
                    {t("open")}
                    <ArrowRight
                      aria-hidden
                      className="size-3.5 transition-transform group-hover:translate-x-0.5"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

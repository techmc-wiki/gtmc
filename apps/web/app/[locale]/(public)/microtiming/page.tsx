import { ArrowRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/headings"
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
  const t = await getTranslations({ locale, namespace: "Microtiming" })
  const microtimings = publishedMicrotimings(getMicrotimingIndex())

  return (
    <div className="page-container-pb">
      <PageHeader title={t("pageTitle")} topMargin />

      <p className="text-tech-main/75 max-w-2xl text-sm leading-relaxed">{t("pageDescription")}</p>

      {microtimings.length === 0 ? (
        <p className="text-tech-main/60 font-mono text-sm">{t("empty")}</p>
      ) : (
        <>
          <p className="text-tech-main/60 font-mono text-xs tracking-[0.08em] uppercase">
            {t("sceneCount", { count: microtimings.length })}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {microtimings.map((microtiming) => (
              <li key={microtiming.repoPath} className="min-w-0">
                <Link
                  href={microtiming.href}
                  className="group border-tech-line bg-surface-overlay hover:border-tech-main focus-visible:border-tech-main flex h-full flex-col gap-3 border p-4 transition-colors outline-none">
                  <span className="text-tech-main-dark text-base font-medium">
                    {microtiming.title}
                  </span>
                  <span className="text-tech-main/50 truncate font-mono text-xs">
                    {microtiming.repoPath}
                  </span>
                  <span className="text-tech-signal mt-auto flex items-center gap-1.5 font-mono text-xs tracking-[0.06em] uppercase">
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

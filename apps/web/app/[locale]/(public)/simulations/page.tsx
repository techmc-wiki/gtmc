import { ArrowRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { PageHeader } from "@/components/ui/headings"
import { Link } from "@/i18n/navigation"
import { publishedSimulations } from "@/lib/ponder/sim/publication-catalog"
import { getSimIndex } from "@/lib/ponder/sim/sim-index.server"
import { toAbsoluteUrl } from "@/lib/site-url"

interface SimulationsPageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: SimulationsPageProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Simulations" })
  const canonical = toAbsoluteUrl(`/${locale}/simulations`)

  return {
    title: t("pageTitle"),
    description: t("pageDescription"),
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl("/en/simulations"),
        zh: toAbsoluteUrl("/zh/simulations"),
        "x-default": toAbsoluteUrl("/zh/simulations"),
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

export default async function SimulationsPage({ params }: SimulationsPageProps) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Simulations" })
  const simulations = publishedSimulations(getSimIndex())

  return (
    <div className="page-container-pb">
      <PageHeader title={t("pageTitle")} topMargin />

      <p className="text-tech-main/75 max-w-2xl text-sm leading-relaxed">{t("pageDescription")}</p>

      {simulations.length === 0 ? (
        <p className="text-tech-main/60 font-mono text-sm">{t("empty")}</p>
      ) : (
        <>
          <p className="text-tech-main/60 font-mono text-xs tracking-[0.08em] uppercase">
            {t("sceneCount", { count: simulations.length })}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {simulations.map((simulation) => (
              <li key={simulation.repoPath} className="min-w-0">
                <Link
                  href={simulation.href}
                  className="group border-tech-line bg-surface-overlay hover:border-tech-main focus-visible:border-tech-main flex h-full flex-col gap-3 border p-4 transition-colors outline-none">
                  <span className="text-tech-main-dark text-base font-medium">
                    {simulation.title}
                  </span>
                  <span className="text-tech-main/50 truncate font-mono text-xs">
                    {simulation.repoPath}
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

import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"

import { SimPonderViewerDynamic } from "@/components/articles/sim-ponder-viewer-dynamic"
import { HideFooter } from "@/components/layout/footer-context"
import { Link } from "@/i18n/navigation"
import { routing } from "@/i18n/routing"
import {
  findSimulation,
  publishedSimulations,
  SIMULATIONS_ROUTE,
} from "@/lib/ponder/sim/publication-catalog"
import { SIM_ASSET_ROUTE } from "@/lib/ponder/sim/sim-index"
import { getSimIndex } from "@/lib/ponder/sim/sim-index.server"
import { toAbsoluteUrl } from "@/lib/site-url"

interface SimulationPageProps {
  params: Promise<{ locale: string; path: string[] }>
}

// The page's entire output is selected by the URL, so the segment has no shell
// worth sharing across links and prefetching still works.
export const instant = false

export function generateStaticParams(): { locale: string; path: string[] }[] {
  const simulations = publishedSimulations(getSimIndex())
  return routing.locales.flatMap((locale) =>
    simulations.map((simulation) => ({ locale, path: simulation.segments })),
  )
}

export async function generateMetadata({ params }: SimulationPageProps): Promise<Metadata> {
  const { locale, path } = await params
  const simulation = findSimulation(getSimIndex(), path)

  // Throwing here propagates the 404; fallback metadata would index an empty page.
  if (simulation === null) {
    notFound()
  }

  const t = await getTranslations({ locale, namespace: "Simulations" })
  const canonical = toAbsoluteUrl(`/${locale}${simulation.href}`)
  const description = t("detailDescription", { title: simulation.title })

  return {
    title: simulation.title,
    description,
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl(`/en${simulation.href}`),
        zh: toAbsoluteUrl(`/zh${simulation.href}`),
        "x-default": toAbsoluteUrl(`/zh${simulation.href}`),
      },
    },
    openGraph: {
      title: simulation.title,
      description,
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

export default async function SimulationPage({ params }: SimulationPageProps) {
  const { locale, path } = await params
  const simulation = findSimulation(getSimIndex(), path)

  if (simulation === null) {
    notFound()
  }

  const t = await getTranslations({ locale, namespace: "Simulations" })

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HideFooter />
      <div className="mb-2 flex items-center justify-between gap-3">
        <h1 className="text-tech-main-dark truncate font-mono text-sm tracking-[0.08em] uppercase">
          {simulation.title}
        </h1>
        <Link
          href={SIMULATIONS_ROUTE}
          className="border-tech-line text-tech-main/75 hover:text-tech-signal focus-visible:text-tech-signal flex shrink-0 items-center border px-2.5 py-1 font-mono text-xs tracking-[0.06em] uppercase transition-colors outline-none">
          {t("backToIndex")}
        </Link>
      </div>
      <div className="flex min-h-[26rem] min-w-0 flex-1 flex-col">
        <SimPonderViewerDynamic root={SIM_ASSET_ROUTE} manifest={simulation.manifest} expanded />
      </div>
    </div>
  )
}

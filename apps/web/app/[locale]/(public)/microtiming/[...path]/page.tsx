import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { notFound } from "next/navigation"

import { MicrotimingPonderViewerDynamic } from "@/components/articles/microtiming-ponder-viewer-dynamic"
import { HideFooter } from "@/components/layout/footer-context"
import { Link } from "@/i18n/navigation"
import { MICROTIMING_ASSET_ROUTE } from "@/lib/microtiming/microtiming-index"
import { getMicrotimingIndex } from "@/lib/microtiming/microtiming-index.server"
import { findMicrotiming, MICROTIMING_ROUTE } from "@/lib/microtiming/publication-catalog"
import { toAbsoluteUrl } from "@/lib/site-url"

interface SimulationPageProps {
  params: Promise<{ locale: string; path: string[] }>
}

// The page's entire output is selected by the URL, so the segment has no shell
// worth sharing across links and prefetching still works.
export const instant = false

// No `generateStaticParams`: a checkout without compiled publications (no
// `.interaction.json` beside any schematic) legitimately has zero routes, and
// Cache Components rejects an empty result at build time. The route renders on
// demand instead; the index is a small local read.

export async function generateMetadata({ params }: SimulationPageProps): Promise<Metadata> {
  const { locale, path } = await params
  const microtiming = findMicrotiming(getMicrotimingIndex(), path)

  // Throwing here propagates the 404; fallback metadata would index an empty page.
  if (microtiming === null) {
    notFound()
  }

  const t = await getTranslations({ locale, namespace: "Microtiming" })
  const canonical = toAbsoluteUrl(`/${locale}${microtiming.href}`)
  const description = t("detailDescription", { title: microtiming.title })

  return {
    title: microtiming.title,
    description,
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl(`/en${microtiming.href}`),
        zh: toAbsoluteUrl(`/zh${microtiming.href}`),
        "x-default": toAbsoluteUrl(`/zh${microtiming.href}`),
      },
    },
    openGraph: {
      title: microtiming.title,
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
  const microtiming = findMicrotiming(getMicrotimingIndex(), path)

  if (microtiming === null) {
    notFound()
  }

  const t = await getTranslations({ locale, namespace: "Microtiming" })

  return (
    // A workspace, not prose: pull up over all but 0.5rem of main's top padding (1rem,
    // sm 1.5rem, lg 2rem) and give that height to the scene.
    <div className="-mt-2 flex h-[calc(var(--main-fill)+0.5rem)] min-h-[30rem] flex-col sm:-mt-4 sm:h-[calc(var(--main-fill)+1rem)] lg:-mt-6 lg:h-[calc(var(--main-fill)+1.5rem)]">
      <HideFooter />
      <div className="mb-2 flex items-center justify-between gap-3">
        <h1 className="text-tech-main-dark truncate font-mono text-sm tracking-[0.08em] uppercase">
          {microtiming.title}
        </h1>
        <Link
          href={MICROTIMING_ROUTE}
          className="border-tech-line text-tech-main/75 hover:text-tech-signal focus-visible:text-tech-signal flex shrink-0 items-center border px-2.5 py-1 font-mono text-xs tracking-[0.06em] uppercase transition-colors outline-none">
          {t("backToIndex")}
        </Link>
      </div>
      <div className="flex min-h-[26rem] min-w-0 flex-1 flex-col">
        <MicrotimingPonderViewerDynamic
          root={MICROTIMING_ASSET_ROUTE}
          manifest={microtiming.manifest}
          expanded
        />
      </div>
    </div>
  )
}

import type { ArticleLocale } from "@gtmc/ssg/articles/types"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { getPublicChapterNav } from "@/lib/articles/public-tree"

import { HomepageClient } from "./_homepage/homepage-client"
import { HomepageDotGrid } from "./_homepage/homepage-dot-grid"
import { TocSection } from "./_homepage/toc-section"

function normalizeLocale(locale: string): ArticleLocale {
  return locale === "en" ? "en" : "zh"
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Homepage" })
  const metaTitle = t("metaTitle")
  const heroDescription = t("heroDescription")
  const canonical = `/${locale}`

  return {
    title: {
      absolute: metaTitle,
    },
    description: heroDescription,
    openGraph: {
      type: "website",
      siteName: "Graduate Texts in Minecraft",
      url: canonical,
      title: metaTitle,
      description: heroDescription,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: metaTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: metaTitle,
      description: heroDescription,
      images: ["/opengraph-image"],
    },
  }
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const normalizedLocale = normalizeLocale(locale)
  const tree = await getPublicChapterNav(normalizedLocale)

  return (
    <div className="bg-background relative isolate flex flex-col overflow-hidden">
      <HomepageDotGrid />
      <section className="relative z-10 flex min-h-(--site-viewport) w-full">
        <HomepageClient />
      </section>
      <TocSection tree={tree} locale={normalizedLocale} />
    </div>
  )
}

import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { GlossaryBrowser } from "@/components/glossary/glossary-browser"
import { PageHeader } from "@/components/ui/headings"
import { loadGlossaryManifest } from "@/lib/glossary/manifest"
import { GLOSSARY_EDIT_URL } from "@/lib/glossary/source"
import { toAbsoluteUrl } from "@/lib/site-url"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Glossary" })
  const canonical = toAbsoluteUrl(`/${locale}/glossary`)

  return {
    title: t("pageTitle"),
    description: t("pageDescription"),
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl("/en/glossary"),
        zh: toAbsoluteUrl("/zh/glossary"),
        "x-default": toAbsoluteUrl("/zh/glossary"),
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

export default async function GlossaryIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const [t, { entries }] = await Promise.all([
    getTranslations({ locale, namespace: "Glossary" }),
    loadGlossaryManifest(),
  ])
  const totalCount = entries.length
  const categoryCounts = new Map<string, number>()

  for (const entry of entries) {
    for (const category of entry.categories) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1)
    }
  }

  const categories = [...categoryCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="page-container-pb">
      <PageHeader title={t("pageTitle")} topMargin />

      <div className="mt-8">
        <GlossaryBrowser
          key={locale}
          categories={categories}
          directEditUrl={process.env.DRAFT_BLOB_STORE_ID ? undefined : GLOSSARY_EDIT_URL}
          locale={locale}
          totalCount={totalCount}
        />
      </div>
    </div>
  )
}

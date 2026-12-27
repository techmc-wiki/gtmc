import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { Playground } from "@/components/microtiming/playground"
import { PageHeader } from "@/components/ui/headings"
import { toAbsoluteUrl } from "@/lib/site-url"

interface PlaygroundPageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: PlaygroundPageProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "MicrotimingPlayground" })
  const canonical = toAbsoluteUrl(`/${locale}/microtiming/playground`)
  const title = t("title")
  const description = t("description")

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        en: toAbsoluteUrl("/en/microtiming/playground"),
        zh: toAbsoluteUrl("/zh/microtiming/playground"),
        "x-default": toAbsoluteUrl("/zh/microtiming/playground"),
      },
    },
    openGraph: {
      title,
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

export default async function PlaygroundPage({ params }: PlaygroundPageProps) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "MicrotimingPlayground" })

  return (
    <div className="page-container-pb">
      <PageHeader title={t("title")} topMargin />
      <p className="type-body text-muted-foreground max-w-2xl">{t("description")}</p>
      <Playground />
    </div>
  )
}

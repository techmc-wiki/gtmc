import { ARTICLE_LOCALES } from "@gtmc/preprocess/articles/types"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import type { Metadata, Viewport } from "next"
import { NextIntlClientProvider, hasLocale } from "next-intl"

// oxlint-disable-next-line import/no-unassigned-import
import "../globals.css"
import { setRequestLocale } from "next-intl/server"
import { cacheLife } from "next/cache"
import { Geist, Geist_Mono, STIX_Two_Text } from "next/font/google"
import { notFound } from "next/navigation"
import React from "react"

import { ClarityAnalytics } from "@/components/layout/clarity-analytics"
import Footer from "@/components/layout/footer"
import { FooterProvider, FooterWrapper } from "@/components/layout/footer-context"
import { GpuCapabilityAnalytics } from "@/components/layout/gpu-capability-analytics"
import { ScrollRoot } from "@/components/layout/navigation-effects"
import { SpeculationRules } from "@/components/layout/speculation-rules"
import { routing } from "@/i18n/routing"
import { buildOrganizationJsonLd, serializeJsonLd } from "@/lib/seo/json-ld"
import { getSiteUrl } from "@/lib/site-url"
import { ThemeProvider, ThemeScript } from "@/lib/theme"

const siteUrl = getSiteUrl()

type AppLocale = (typeof routing.locales)[number]

async function getCachedMessages(locale: AppLocale) {
  "use cache"
  cacheLife("max")

  switch (locale) {
    case "en":
      return (await import("@/messages/en.json")).default
    case "zh":
      return (await import("@/messages/zh.json")).default
  }
}

const geistSans = Geist({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-sans",
  adjustFontFallback: false,
})

const geistMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
  adjustFontFallback: false,
})

const stixTwoText = STIX_Two_Text({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-stix-two-text",
  adjustFontFallback: false,
})

const baseFontVariables = `${geistSans.variable} ${geistMono.variable} ${stixTwoText.variable}`

const jsonLd = serializeJsonLd([
  buildOrganizationJsonLd(siteUrl),
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Graduate Texts in Minecraft",
    url: siteUrl,
    description:
      "Graduate Texts in Minecraft (GTMC) is a community-written open textbook on technical Minecraft: redstone, game mechanics, chunk systems, and engine internals.",
    inLanguage: ARTICLE_LOCALES,
  },
])

const DEFAULT_SITE_DESCRIPTION =
  "Graduate Texts in Minecraft (GTMC) is a community-written open textbook on technical Minecraft: redstone, game mechanics, chunk systems, and engine internals."

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  const canonical = `/${locale}`

  return {
    metadataBase: new URL(siteUrl),
    title: {
      default: "Graduate Texts in Minecraft",
      template: "%s | GTMC",
    },
    icons: {
      icon: "/logo-mark-light.svg",
    },
    description: DEFAULT_SITE_DESCRIPTION,
    verification: {
      google: "QE8InawtRuO1F7YrvI1JN56__AFPCAFo6Gn-Vi1QJI8",
    },
    alternates: {
      canonical,
      languages: {
        zh: "/zh",
        en: "/en",
        "x-default": "/zh",
      },
    },
    openGraph: {
      type: "website",
      siteName: "Graduate Texts in Minecraft",
      url: canonical,
      title: "Graduate Texts in Minecraft",
      description: DEFAULT_SITE_DESCRIPTION,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Graduate Texts in Minecraft",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "Graduate Texts in Minecraft",
      description: DEFAULT_SITE_DESCRIPTION,
      images: ["/opengraph-image"],
    },
  }
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f4ef" },
    { media: "(prefers-color-scheme: dark)", color: "#101826" },
  ],
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function RootLayout({
  children,
  params,
}: Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>) {
  const { locale } = await params

  if (!hasLocale(routing.locales, locale)) {
    notFound()
  }

  const unstable_setRequestLocale = setRequestLocale
  unstable_setRequestLocale(locale)

  const messages = await getCachedMessages(locale)

  return (
    <html
      lang={locale}
      className={`${baseFontVariables} motion-safe:scroll-smooth`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning>
      <head>
        <ThemeScript />
        <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd} />
      </head>
      <body className="bg-tech-bg/50 h-dvh w-full overflow-hidden antialiased">
        <ClarityAnalytics />
        <Analytics />
        <GpuCapabilityAnalytics />
        <SpeedInsights />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider>
            <FooterProvider>
              <ScrollRoot>
                {children}
                <FooterWrapper>
                  <Footer />
                </FooterWrapper>
              </ScrollRoot>
            </FooterProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
        <SpeculationRules />
      </body>
    </html>
  )
}

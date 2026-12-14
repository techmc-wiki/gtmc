import {
  ARTICLE_LOCALES,
  SOURCE_ARTICLE_LOCALE,
  type ArticleLocale,
} from "@gtmc/preprocess/articles/types"
import { type NextRequest } from "next/server"

import { hasArticleLocale } from "@/lib/articles/manifest"
import { getCachedLocalizedArticleEntry } from "@/lib/articles/manifest-cached"
import { createOgImage } from "@/lib/og/image"

const OG_CACHE_CONTROL = "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800"
const TRANSLATION_LOCALE: ArticleLocale =
  ARTICLE_LOCALES.find((locale) => locale !== SOURCE_ARTICLE_LOCALE) ?? SOURCE_ARTICLE_LOCALE

async function handleArticleOgRequest(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string[] }> },
) {
  const { slug } = await params
  let slugPath: string
  try {
    const decoded = slug.map((s) => decodeURIComponent(s))
    if (decoded.some((s) => s.includes(".."))) {
      return new Response("Invalid slug", { status: 400 })
    }
    slugPath = decoded.join("/")
  } catch {
    return new Response("Invalid slug encoding", { status: 400 })
  }
  const locale =
    request.nextUrl.searchParams.get("locale") === TRANSLATION_LOCALE
      ? TRANSLATION_LOCALE
      : SOURCE_ARTICLE_LOCALE

  if (!hasArticleLocale(slugPath, locale)) {
    return new Response("Not Found", { status: 404 })
  }

  const entry = await getCachedLocalizedArticleEntry(slugPath, locale)
  if (!entry) return new Response("Not Found", { status: 404 })

  const title =
    entry.titleByLocale[locale]?.trim() ||
    entry.introTitle?.trim() ||
    entry.chapterTitle?.trim() ||
    entry.titleByLocale[SOURCE_ARTICLE_LOCALE]?.trim() ||
    slug.at(-1)?.replaceAll("-", " ") ||
    "GTMC"

  return createOgImage(title, { "Cache-Control": OG_CACHE_CONTROL })
}

export { handleArticleOgRequest as GET }

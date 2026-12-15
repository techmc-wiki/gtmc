import {
  ARTICLE_LOCALES,
  SOURCE_ARTICLE_LOCALE,
  type ArticleLocale,
} from "@gtmc/preprocess/articles/types"
import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"

import { getPublicChapterNav } from "@/lib/articles/public-tree"

const TREE_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=300"
const VALID_LOCALES = new Set<ArticleLocale>(ARTICLE_LOCALES)

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const rawLocale = searchParams.get("locale") ?? SOURCE_ARTICLE_LOCALE
  const locale = VALID_LOCALES.has(rawLocale as ArticleLocale)
    ? (rawLocale as ArticleLocale)
    : SOURCE_ARTICLE_LOCALE

  try {
    const tree = await getPublicChapterNav(locale)
    return NextResponse.json(tree, {
      headers: {
        "Cache-Control": TREE_CACHE_CONTROL,
      },
    })
  } catch (error) {
    const isDev = process.env.NODE_ENV === "development"
    const message = error instanceof Error ? error.message : "Unknown error"

    if (isDev) {
      console.error('[articles/tree] Failed to load tree for locale="%s":', locale, error)
      return NextResponse.json(
        { error: message, locale },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      )
    }

    return NextResponse.json(
      { error: message, locale },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    )
  }
}

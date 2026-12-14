import * as React from "react"

import { resolveArticleLocale } from "@/lib/articles/article-request"
import { getPublicChapterNav } from "@/lib/articles/public-tree"

import { ArticlesLayoutClient } from "./articles-layout-client"

export default async function ArticlesLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  const normalizedLocale = resolveArticleLocale(locale)
  const tree = await getPublicChapterNav(normalizedLocale)

  return <ArticlesLayoutClient tree={tree}>{children}</ArticlesLayoutClient>
}

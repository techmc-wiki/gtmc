import type { ArticleLocale } from "@gtmc/preprocess/articles/types"
import { getTranslations } from "next-intl/server"
import * as React from "react"

import type { HookSidebarItem } from "@/components/articles/hook-sidebar"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { resolveArticleLocale } from "@/lib/articles/article-request"
import type { ChapterNavNode } from "@/lib/articles/chapter-nav-types"
import { getPublicChapterNav } from "@/lib/articles/public-tree"
import { articleUrl } from "@/lib/articles/url"

import { ArticlesLayoutClient } from "./articles-layout-client"

/** Flatten the server tree once so the client only receives its nav rows. */
function getNavigationItems(
  nodes: ChapterNavNode[],
  depth = 0,
  items: HookSidebarItem[] = [],
): HookSidebarItem[] {
  for (const node of nodes) {
    items.push(
      node.isFolder
        ? { id: node.id, label: node.title, depth }
        : {
            id: node.id,
            label: node.title,
            href: articleUrl(node.slug),
            depth,
          },
    )
    getNavigationItems(node.children, depth + 1, items)
  }
  return items
}

async function ArticleSkeleton({ locale }: { locale: ArticleLocale }) {
  const t = await getTranslations({ locale, namespace: "Article" })

  return (
    <div className="lg:bg-card relative lg:min-h-screen lg:border lg:p-8">
      <output className="sr-only">{t("loading")}</output>
      <div aria-hidden className="space-y-5">
        <SegmentedBar className="h-5 w-28" opacity="high" />
        <SegmentedBar className="h-20 sm:h-12" opacity="low" />
        <SegmentedBar className="aspect-2/1 h-auto" opacity="low" />
        <SegmentedBar className="h-7 w-3/4" opacity="high" />
        <SegmentedBar />
        <SegmentedBar />
        <SegmentedBar className="w-2/3" />
      </div>
    </div>
  )
}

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

  return (
    <>
      <div aria-hidden className="bg-background absolute inset-0 lg:hidden" />
      <ArticlesLayoutClient items={getNavigationItems(tree)}>
        {/* Keep this boundary above the changing slug so transitions retain the current article. */}
        <React.Suspense fallback={<ArticleSkeleton locale={normalizedLocale} />}>
          {children}
        </React.Suspense>
      </ArticlesLayoutClient>
    </>
  )
}

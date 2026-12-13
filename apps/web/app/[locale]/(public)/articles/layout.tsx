import * as React from "react"

import type { HookSidebarItem } from "@/components/articles/hook-sidebar"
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
        <div className="lg:bg-card relative min-w-0 lg:min-h-screen lg:border lg:p-8">
          {children}
        </div>
      </ArticlesLayoutClient>
    </>
  )
}

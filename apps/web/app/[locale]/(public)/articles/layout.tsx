import type { ArticleLocale } from "@gtmc/ssg/articles/types"
import * as React from "react"

import type { HookSidebarItem } from "@/components/articles/hook-sidebar"
import type { ChapterNavNode } from "@/lib/articles/chapter-nav-types"
import { getPublicChapterNav } from "@/lib/articles/public-tree"
import { articleUrl } from "@/lib/articles/url"

import { ArticlesLayoutClient } from "./articles-layout-client"

function normalizeLocale(locale: string): ArticleLocale {
  return locale === "en" ? "en" : "zh"
}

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
  const normalizedLocale = normalizeLocale(locale)
  const tree = await getPublicChapterNav(normalizedLocale)

  return <ArticlesLayoutClient items={getNavigationItems(tree)}>{children}</ArticlesLayoutClient>
}

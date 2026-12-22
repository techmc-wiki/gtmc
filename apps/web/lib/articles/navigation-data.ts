import type { ChapterNavNode } from "@/lib/articles/chapter-nav-types"

import { getLocalizedArticleEntry } from "./manifest"

interface FlatArticle {
  slug: string
  title: string
  parentPath: string
  chapterTitle?: string
}

interface ArticleInfo {
  slug: string
  title: string
  isCrossFolder: boolean
  chapterTitle?: string
}

interface NavigationResult {
  prev: ArticleInfo | null
  next: ArticleInfo | null
}

export interface AppendixGroup {
  owner: ChapterNavNode
  nodes: ChapterNavNode[]
}

export function partitionAppendixNodes(nodes: ChapterNavNode[]): {
  regularNodes: ChapterNavNode[]
  appendixGroups: AppendixGroup[]
} {
  const regularNodes: ChapterNavNode[] = []
  const appendixGroups: AppendixGroup[] = []

  for (const node of nodes) {
    if (node.isAppendix) {
      appendixGroups.push({
        owner: node,
        nodes: node.isFolder ? node.children : [node],
      })
    } else {
      regularNodes.push(node)
    }
  }

  return { regularNodes, appendixGroups }
}

export function collectAppendixGroups(nodes: ChapterNavNode[]): AppendixGroup[] {
  const groups: AppendixGroup[] = []

  for (const node of nodes) {
    if (node.isAppendix) {
      groups.push({ owner: node, nodes: node.isFolder ? node.children : [node] })
    } else {
      groups.push(...collectAppendixGroups(node.children))
    }
  }

  return groups
}

export function findNavigationOwner(
  tree: ChapterNavNode[],
  currentSlug: string,
): ChapterNavNode | null {
  function visit(
    node: ChapterNavNode,
    root: ChapterNavNode | null,
    appendix: ChapterNavNode | null,
  ): ChapterNavNode | null {
    const nextAppendix = node.isAppendix ? node : appendix
    if (node.slug === currentSlug) return nextAppendix ?? root ?? node

    for (const child of node.children) {
      const owner = visit(child, root, nextAppendix)
      if (owner) return owner
    }
    return null
  }

  for (const root of tree) {
    const owner = visit(root, root.isFolder ? root : null, null)
    if (owner) return owner
  }
  return null
}

// Public navigation puts a chapter's introduction first when it has one.
function firstReadableSlug(node: ChapterNavNode): string | undefined {
  if (!node.isFolder) return node.slug
  for (const child of node.children) {
    const slug = firstReadableSlug(child)
    if (slug) return slug
  }
}

/** Keep chapter titles, but link directly to readable pages to avoid a redirect. */
export function getNavigationBreadcrumbs(
  tree: ChapterNavNode[],
  currentSlug: string,
): { title: string; slug: string; isCurrentPage: boolean }[] {
  const path = findNavigationPath(tree, currentSlug)
  if (!path) {
    return []
  }

  // An introduction shares its folder's slug, so the path ends at the folder.
  const currentPage = path.at(-1)
  const chapters = path.filter((node) => node.isFolder)
  return (chapters.length > 0 ? chapters : path).map((node) => ({
    title: node.title,
    slug: firstReadableSlug(node) ?? node.slug,
    isCurrentPage: node === currentPage,
  }))
}

function findNavigationPath(
  nodes: ChapterNavNode[],
  currentSlug: string,
  parents: ChapterNavNode[] = [],
): ChapterNavNode[] | null {
  for (const node of nodes) {
    const path = [...parents, node]
    if (node.slug === currentSlug) {
      return path
    }

    const nested = findNavigationPath(node.children, currentSlug, path)
    if (nested) {
      return nested
    }
  }

  return null
}

function visitArticleNodes(
  nodes: ChapterNavNode[],
  visitor: (node: ChapterNavNode, parent: ChapterNavNode | null) => void,
  parent: ChapterNavNode | null = null,
): void {
  for (const node of nodes) {
    if (!node.isFolder) {
      visitor(node, parent)
    }
    if (node.children.length > 0) {
      visitArticleNodes(node.children, visitor, node)
    }
  }
}

export function flattenArticleNodes(tree: ChapterNavNode[]): ChapterNavNode[] {
  const articles: ChapterNavNode[] = []
  visitArticleNodes(tree, (node) => articles.push(node))
  return articles
}

export function flattenArticleTree(tree: ChapterNavNode[]): FlatArticle[] {
  const result: FlatArticle[] = []

  visitArticleNodes(tree, (node, parent) => {
    const inferredParentPath = node.isReadmeIntro
      ? node.slug
      : node.slug.split("/").slice(0, -1).join("/")
    const parentPath = parent?.slug || inferredParentPath
    result.push({
      slug: node.slug,
      title: node.title,
      parentPath,
      ...(parent ? { chapterTitle: parent.title } : {}),
    })
  })
  return result
}

export interface ArticleNavigationEntry {
  filePath: string
  slug: string
  index: number
  isFolder: boolean
  children?: ArticleNavigationEntry[]
}

export function compareIndex(a: number, b: number): number {
  const aNoIndex = a === -1
  const bNoIndex = b === -1

  if (aNoIndex !== bNoIndex) {
    return aNoIndex ? 1 : -1
  }

  if (aNoIndex && bNoIndex) {
    return 0
  }

  return a - b
}

export function getFirstArticleInChapter(
  articles: ArticleNavigationEntry[],
): ArticleNavigationEntry | null {
  if (!articles || articles.length === 0) {
    return null
  }

  const sorted = [...articles].toSorted((a, b) => {
    const indexCmp = compareIndex(a.index, b.index)
    if (indexCmp !== 0) {
      return indexCmp
    }

    const aFileName = a.filePath.split("/").pop() || ""
    const bFileName = b.filePath.split("/").pop() || ""
    return aFileName.localeCompare(bFileName)
  })

  return sorted[0]
}

export async function getArticleNavigation(
  currentSlug: string,
  articles: FlatArticle[],
  locale: "en" | "zh" = "zh",
): Promise<NavigationResult> {
  const currentIndex = articles.findIndex((a) => a.slug === currentSlug)

  if (currentIndex === -1) {
    return { prev: null, next: null }
  }

  const getChapterTitle = async (article: FlatArticle): Promise<string | undefined> => {
    if (article.chapterTitle) {
      return article.chapterTitle
    }

    if (!article.parentPath) {
      return undefined
    }

    const entry = await getLocalizedArticleEntry(article.parentPath, locale)
    const chapterTitle = entry?.chapterTitle || entry?.titleByLocale[locale]?.trim()
    if (chapterTitle) {
      return chapterTitle
    }

    const parts = article.parentPath.split("/")
    return parts.at(-1)
  }

  const prev =
    currentIndex > 0
      ? {
          slug: articles[currentIndex - 1].slug,
          title: articles[currentIndex - 1].title,
          isCrossFolder:
            articles[currentIndex - 1].parentPath !== articles[currentIndex].parentPath,
          chapterTitle: await getChapterTitle(articles[currentIndex - 1]),
        }
      : null

  const next =
    currentIndex < articles.length - 1
      ? {
          slug: articles[currentIndex + 1].slug,
          title: articles[currentIndex + 1].title,
          isCrossFolder:
            articles[currentIndex + 1].parentPath !== articles[currentIndex].parentPath,
          chapterTitle: await getChapterTitle(articles[currentIndex + 1]),
        }
      : null

  return { prev, next }
}

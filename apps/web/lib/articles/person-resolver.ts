/**
 * Resolves identities between `people.yml` mention keys and canonical manifest
 * handles using the generated article people data.
 */

import {
  canonicalizeHandleFromData,
  getProfileHandlesFromData,
  getUniqueAuthorsFromData,
  isAttributionExcludedFromData,
  isMaintainerFromData,
  isSameAuthorFromData,
  resolveAuthorPersonFromData,
  resolveProfileHandleFromData,
} from "@gtmc/preprocess/articles/people"
import type { ArticleLocale, ArticleManifest } from "@gtmc/preprocess/articles/types"

import { loadArticleManifest } from "@/lib/articles/manifest"
import type { ResolvedPerson } from "@/lib/articles/people"
import { ARTICLE_PEOPLE_DATA } from "@/lib/articles/people-data"

export interface AuthorArticleSummary {
  slug: string
  filePath: string
  title: string
  description: string
  locale: ArticleLocale
  author: string | undefined
  coAuthors: string[] | undefined
  index: number
  isAppendix: boolean
  isPreface: boolean
  isAdvanced: boolean | undefined
}

export function isArticleAttributionExcluded(handle: string): boolean {
  return isAttributionExcludedFromData(ARTICLE_PEOPLE_DATA, handle)
}

/**
 * Returns canonical human-maintainer handles that have public person profiles;
 * service accounts and unmatched maintainer entries are excluded.
 */
export function getMaintainerHandles(): string[] {
  return [...ARTICLE_PEOPLE_DATA.maintainerHandles]
}

/** Resolves aliases case-insensitively while excluding service accounts. */
export function isMaintainer(handle: string): boolean {
  return isMaintainerFromData(ARTICLE_PEOPLE_DATA, handle)
}

/**
 * Resolves a manifest handle to its full person profile, or a usable fallback
 * profile when no `people.yml` entry is known.
 */
export function resolveAuthorPerson(handle: string): ResolvedPerson {
  return resolveAuthorPersonFromData(ARTICLE_PEOPLE_DATA, handle)
}

/**
 * Returns a people key's canonical handle only when that handle has a public
 * author or maintainer profile route.
 */
export function getAuthorProfileHandle(peopleKey: string): string | null {
  return ARTICLE_PEOPLE_DATA.people[peopleKey]?.profileHandle ?? null
}

/**
 * Returns sorted canonical handles from non-folder article attribution, omitting
 * configured exclusions. An omitted manifest is loaded from disk.
 */
export function getUniqueAuthors(manifest?: ArticleManifest): string[] {
  return getUniqueAuthorsFromData(ARTICLE_PEOPLE_DATA, manifest ?? loadArticleManifest())
}

/**
 * Returns the union of public article-author and maintainer handles. The two
 * role sets remain independent.
 */
export function getProfileHandles(manifest?: ArticleManifest): string[] {
  return getProfileHandlesFromData(ARTICLE_PEOPLE_DATA, manifest ?? loadArticleManifest())
}

/**
 * Resolves a profile URL handle or alias to a canonical public profile handle.
 */
export function resolveProfileHandle(handle: string, manifest?: ArticleManifest): string | null {
  return resolveProfileHandleFromData(
    ARTICLE_PEOPLE_DATA,
    handle,
    manifest ?? loadArticleManifest(),
  )
}

export function isSameAuthor(first: string, second: string): boolean {
  return isSameAuthorFromData(ARTICLE_PEOPLE_DATA, first, second)
}

/**
 * Returns localized summaries where the input handle matches a primary or
 * co-author, accepting either a canonical manifest handle or a known alias.
 */
export function getArticlesByAuthor(
  handle: string,
  locale: ArticleLocale,
  manifest?: ArticleManifest,
): AuthorArticleSummary[] {
  const entries = manifest ?? loadArticleManifest()

  const canonical = canonicalizeHandleFromData(ARTICLE_PEOPLE_DATA, handle)
  const matchKey = canonical.toLowerCase()

  const results: AuthorArticleSummary[] = []

  for (const entry of Object.values(entries)) {
    if (entry.isFolder) continue
    if (!entry.availableLocales.includes(locale)) continue

    const isAuthor =
      entry.author !== undefined &&
      canonicalizeHandleFromData(ARTICLE_PEOPLE_DATA, entry.author).toLowerCase() === matchKey
    const isCoAuthor =
      entry.coAuthors?.some(
        (co) => canonicalizeHandleFromData(ARTICLE_PEOPLE_DATA, co).toLowerCase() === matchKey,
      ) ?? false

    if (!isAuthor && !isCoAuthor) continue

    results.push({
      slug: entry.slug,
      filePath: entry.filePath,
      title: entry.titleByLocale[locale]?.trim() || entry.slug,
      description: entry.descriptionByLocale[locale]?.trim() || "",
      locale,
      author: entry.author,
      coAuthors: entry.coAuthors,
      index: entry.index,
      isAppendix: entry.isAppendix,
      isPreface: entry.isPreface,
      isAdvanced: entry.isAdvanced,
    })
  }

  return results.toSorted((a, b) => {
    if (a.index !== b.index) return a.index - b.index
    return a.slug.localeCompare(b.slug)
  })
}

import fs from "fs"
import path from "path"

import { type ArticleContentArtifact } from "@gtmc/preprocess/articles/content"
import { articleArtifactPath } from "@gtmc/preprocess/articles/layout"
import { ARTICLE_LOCALES, type ArticleLocale } from "@gtmc/preprocess/articles/types"
import { cacheLife, cacheTag } from "next/cache"

function parseArticleContentArtifact(
  raw: string,
  slug: string,
  artifactPath: string,
): ArticleContentArtifact | null {
  try {
    return JSON.parse(raw) as ArticleContentArtifact
  } catch {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        `[article-content-store] Invalid JSON in artifact for slug "${slug}": ${artifactPath}`,
      )
      return null
    }
    throw new Error(
      `[article-content-store] Invalid JSON in artifact for slug "${slug}": ${artifactPath}`,
    )
  }
}

/**
 * Loads the generated article content artifact. Missing and malformed
 * artifacts yield `null` only in development; production throws.
 */
export async function getArticleContentBySlug(
  slug: string,
  locale: ArticleLocale,
): Promise<ArticleContentArtifact | null> {
  "use cache"
  cacheLife("max")
  cacheTag(`article-${locale}-${slug}`)
  if (!ARTICLE_LOCALES.includes(locale)) {
    if (process.env.NODE_ENV === "development") {
      console.warn(`[article-content-store] Invalid locale "${locale}" for slug "${slug}"`)
      return null
    }
    throw new Error(`[article-content-store] Invalid locale "${locale}" for slug "${slug}"`)
  }

  const filePath = articleArtifactPath(path.join(process.cwd(), "data"), locale, slug)

  let raw: string

  try {
    raw = fs.readFileSync(filePath, "utf-8")
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.warn(`[article-content-store] Missing artifact for slug "${slug}": ${filePath}`)
      return null
    }

    throw new Error(
      `[article-content-store] Failed to load artifact for slug "${slug}": ${filePath}`,
      { cause: error },
    )
  }

  return parseArticleContentArtifact(raw, slug, filePath)
}

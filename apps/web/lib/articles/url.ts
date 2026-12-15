import { ARTICLE_ASSET_URL_PREFIX } from "@gtmc/preprocess/articles/paths"

import { encodeSlug } from "@/lib/articles/slug-resolver"

export function articleUrl(slug: string): string {
  return `/articles/${encodeSlug(slug)}`
}

export function getArticleAssetPublicUrl(assetPath: string): string {
  if (
    assetPath.startsWith("/") ||
    assetPath.startsWith("https://") ||
    assetPath.startsWith("http://")
  ) {
    return assetPath
  }

  return `${ARTICLE_ASSET_URL_PREFIX}/${assetPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`
}

/**
 * Content-addressed URL for an article asset, falling back to the prefix-shaped
 * URL when the artifact carries no entry for it.
 */
export function getArticleAssetUrl(
  assets: Record<string, string> | undefined,
  assetPath: string,
): string {
  return assets?.[assetPath] ?? getArticleAssetPublicUrl(assetPath)
}

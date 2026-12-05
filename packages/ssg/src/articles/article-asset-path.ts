const EXTERNAL_URL_RE = /^https?:\/\//

/**
 * Article-root-relative path for a local asset reference, or `null` when the
 * reference is empty, external, or escapes the articles root.
 *
 * This is the identity shared by the content build (which copies the file into
 * `public/article-assets/<hash>/<key>`) and the renderer (which looks the key up
 * in the artifact's `assets` map). It must stay free of Node builtins so both
 * sides can import it.
 */
export function resolveArticleAssetKey(
  assetSrc: string | undefined,
  articleFilePath: string,
): string | null {
  if (!assetSrc) return null

  const trimmedSrc = assetSrc.trim()
  if (!trimmedSrc || isExternalArticleAssetUrl(trimmedSrc)) return null

  const segments = trimmedSrc.startsWith("/")
    ? []
    : articleFilePath.replaceAll("\\", "/").split("/").slice(0, -1)

  for (const segment of trimmedSrc.replaceAll("\\", "/").split("/")) {
    if (!segment || segment === ".") continue

    if (segment === "..") {
      if (segments.length === 0) return null
      segments.pop()
      continue
    }

    segments.push(segment)
  }

  const key = segments.join("/")
  if (!key || key === ".." || key.startsWith("../")) return null

  return key
}

/**
 * Resolves an article asset reference. External URLs are returned unchanged so
 * callers can treat remote and local assets uniformly; traversals that leave the
 * articles root resolve to `null`.
 */
export function resolveArticleAssetPath(
  assetSrc: string | undefined,
  articleFilePath: string,
): string | null {
  if (!assetSrc) return null

  const trimmedSrc = assetSrc.trim()
  if (!trimmedSrc) return null
  if (isExternalArticleAssetUrl(trimmedSrc)) return trimmedSrc

  return resolveArticleAssetKey(trimmedSrc, articleFilePath)
}

export function isExternalArticleAssetUrl(assetSrc: string): boolean {
  return EXTERNAL_URL_RE.test(assetSrc)
}

export function isLocalArticleAssetPath(assetSrc: string): boolean {
  return !isExternalArticleAssetUrl(assetSrc)
}

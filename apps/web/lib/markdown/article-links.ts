import type { ArticleEntry } from "@gtmc/preprocess/articles/types"

import { articleUrl } from "@/lib/articles/url"
import { hasExplicitUrlScheme, resolveRelativeArticlePath } from "@/lib/markdown/url-utils"

type ArticleFiles = Pick<ArticleEntry, "filePath" | "localizedFilePaths" | "slug">

function sourceKey(file: string) {
  return file.replaceAll("\\", "/").replace(/(?:\.(?:en|zh))?\.md$/i, "")
}

export function createArticleLinkResolver(
  rawPath: string,
  manifest?: Record<string, ArticleFiles>,
) {
  let slugs: Map<string, string> | undefined

  return (href: string) => {
    if (!href || /^[#?]/.test(href) || href.startsWith("//") || hasExplicitUrlScheme(href)) {
      return href
    }
    const rooted = href.startsWith("/")
    if (rooted && !/^[^?#]+\.md(?:[?#]|$)/i.test(href)) return href

    // Markdown encodes the path already. Only decode the filename for lookup.
    const end = href.search(/[?#]/)
    const path = end < 0 ? href : href.slice(0, end)
    const suffix = end < 0 ? "" : href.slice(end)
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      return href
    }

    if (!slugs && manifest) {
      slugs = new Map()
      for (const entry of Object.values(manifest)) {
        slugs.set(sourceKey(entry.filePath), entry.slug)
        for (const file of Object.values(entry.localizedFilePaths)) {
          if (file) slugs.set(sourceKey(file), entry.slug)
        }
      }
    }

    const file = rooted ? decoded.slice(1) : resolveRelativeArticlePath(rawPath, decoded)
    const key = sourceKey(file)
    // Older references include the section number even when the source no longer does.
    const slug = slugs?.get(key) ?? slugs?.get(key.replace(/(^|\/)\d+-(?=[^/]+$)/, "$1"))
    if (slug) return articleUrl(slug) + suffix
    return rooted ? href : articleUrl(file) + suffix
  }
}

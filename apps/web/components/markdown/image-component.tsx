import { resolveArticleAssetKey } from "@gtmc/preprocess/articles/article-asset-path"
import type { CSSProperties } from "react"

import { ArticleImage } from "@/components/markdown/article-image"
import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

function decodeImageSource(src: string): string {
  try {
    return decodeURI(src)
  } catch {
    return src
  }
}
function getFallbackImageAlt(alt: unknown, src: string, rawPath: string): string {
  if (typeof alt === "string" && alt.trim().length > 0) {
    return alt.trim()
  }

  const filename = src.split("/").pop()?.split("?")[0] || ""
  try {
    const nameWithoutExt = decodeURIComponent(filename)
      .replace(/\.[^/.]+$/, "")
      .replaceAll(/[-_.]+/g, " ")
      .trim()
    if (nameWithoutExt) return nameWithoutExt
  } catch {
    if (filename) return filename
  }

  const articleName = rawPath
    .split("/")
    .pop()
    ?.replace(/\.(?:zh|en)?\.mdx?$/iu, "")
  if (articleName) return `${articleName} illustration`

  return "Article illustration"
}

export function createImageComponent(rawPath: string, assetUrls?: Record<string, string>) {
  function ImageComponent({
    src: initialSrc,
    alt,
    style,
  }: MarkdownComponentProps & { style?: CSSProperties }) {
    const originalSrc = (initialSrc as string) || ""
    const assetKey = resolveArticleAssetKey(decodeImageSource(originalSrc), rawPath)
    const src = (assetKey ? assetUrls?.[assetKey] : undefined) ?? originalSrc

    return <ArticleImage src={src} alt={getFallbackImageAlt(alt, src, rawPath)} style={style} />
  }

  ImageComponent.displayName = "ImageComponent"

  return ImageComponent
}

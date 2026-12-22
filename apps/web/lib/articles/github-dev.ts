import { ARTICLES_SOURCE_BRANCH } from "@/lib/articles/source"

export const ARTICLES_GITHUB_DEV_URL = "https://github.dev/techmc-wiki/Articles"

export function githubDevArticleUrl(filePath: string): string {
  const parts = filePath.split("/")
  if (
    !filePath.trim() ||
    filePath.includes("\\") ||
    filePath.includes("\0") ||
    parts.some((part) => !part || part === "." || part === "..")
  ) {
    return ARTICLES_GITHUB_DEV_URL
  }

  // Legacy /draft/new?file= links omitted the final .md, including on translations.
  const suffix = /\.md$/i.test(filePath) ? "" : ".md"
  const path = parts.map(encodeURIComponent).join("/")
  return `${ARTICLES_GITHUB_DEV_URL}/blob/${ARTICLES_SOURCE_BRANCH}/${path}${suffix}`
}

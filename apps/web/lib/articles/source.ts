// Public contribution links and previews always target the upstream repository.
export const ARTICLES_REPOSITORY = "techmc-wiki/Articles"
export const ARTICLES_GITHUB_URL = `https://github.com/${ARTICLES_REPOSITORY}`
export const ARTICLES_GITHUB_DEV_URL = `https://github.dev/${ARTICLES_REPOSITORY}`

// Local builds may read a fork, without redirecting public authoring links to it.
export const ARTICLES_BUILD_REPOSITORY = `${process.env.GITHUB_ARTICLES_REPO_OWNER || "techmc-wiki"}/${process.env.GITHUB_ARTICLES_REPO_NAME || "Articles"}`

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

  return `${ARTICLES_GITHUB_DEV_URL}/blob/main/${parts.map(encodeURIComponent).join("/")}`
}

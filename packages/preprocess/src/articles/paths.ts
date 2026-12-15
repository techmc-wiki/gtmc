export const MANIFEST_FILE_NAME = "manifest.json"
export const ARTICLE_ARTIFACTS_DIR_NAME = "articles"
export const ARTICLE_ASSETS_DIR_NAME = "article-assets"
export const ARTICLE_ASSET_URL_PREFIX = "/article-assets"
export const SEARCH_DOCUMENTS_DIR_NAME = "search"
export const PEOPLE_DATA_FILE_NAME = "people.json"

export function articleAssetUrl(assetHash: string, assetKey: string): string {
  return `${ARTICLE_ASSET_URL_PREFIX}/${assetHash}/${assetKey
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`
}

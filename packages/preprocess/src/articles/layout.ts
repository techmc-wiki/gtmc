import path from "node:path"

import { artifactFilename } from "./content"
import {
  ARTICLE_ARTIFACTS_DIR_NAME,
  ARTICLE_ASSETS_DIR_NAME,
  MANIFEST_FILE_NAME,
  PEOPLE_DATA_FILE_NAME,
  SEARCH_DOCUMENTS_DIR_NAME,
} from "./paths"
import type { ArticleLocale } from "./types"

export * from "./paths"

export function manifestPath(dataDir: string): string {
  return path.join(dataDir, MANIFEST_FILE_NAME)
}

export function articleArtifactsDir(dataDir: string): string {
  return path.join(dataDir, ARTICLE_ARTIFACTS_DIR_NAME)
}

export function articleArtifactsTempDir(dataDir: string): string {
  return path.join(dataDir, `${ARTICLE_ARTIFACTS_DIR_NAME}.tmp`)
}

export function articleArtifactPath(dataDir: string, locale: ArticleLocale, slug: string): string {
  return path.join(articleArtifactsDir(dataDir), locale, `${artifactFilename(slug)}.json`)
}

export function articleAssetDir(publicDir: string): string {
  return path.join(publicDir, ARTICLE_ASSETS_DIR_NAME)
}

export function searchDocumentsPath(dataDir: string, locale: ArticleLocale): string {
  return path.join(dataDir, SEARCH_DOCUMENTS_DIR_NAME, `${locale}.json`)
}

export function peopleDataPath(dataDir: string): string {
  return path.join(dataDir, PEOPLE_DATA_FILE_NAME)
}

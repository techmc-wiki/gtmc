import type { CodeReference } from "../markdown/code-provenance"
import type { TranslationFreshness, TranslationStatusDetail } from "./types"

export interface ArticleContentFrontmatter {
  title?: string
  "chapter-title"?: string
  "intro-title"?: string
  description?: string
  index?: number
  "is-advanced"?: boolean
  banner?: { src: string; alt?: string }
  author?: string
  coAuthors?: string[]
  created?: string
  lastmod?: string
  translatedFromRevision?: string
  translationFreshness?: TranslationFreshness
  isAdvanced?: boolean
}

export interface ArticleContentArtifact {
  content: string
  frontmatter: ArticleContentFrontmatter
  codeReferences: CodeReference[]
  /**
   * Article-root-relative asset path to its content-addressed public URL.
   * Absent on artifacts generated before article assets moved to `public/`.
   */
  assets?: Record<string, string>
  translationStatus?: TranslationStatusDetail
}

/**
 * Maps a slug to the stable, flat filename used by generated article artifacts.
 * Percent escapes are represented with `~` so `/` cannot create directories and
 * persisted artifact paths remain compatible.
 */
export function artifactFilename(slug: string): string {
  return encodeURIComponent(slug).replaceAll("%", "~")
}

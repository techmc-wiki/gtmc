export const SOURCE_README_FILE_NAME = "README.zh.md"
export const SOURCE_README_FALLBACK_FILE_NAME = "README.md"
export const TRANSLATION_README_FILE_NAME = "README.en.md"

export function isReservedArticlePath(filePath: string): boolean {
  return filePath.split("/").some((segment) => segment.startsWith("_"))
}

export function isReadmeLocaleFile(filename: string): boolean {
  return /^README(?:\.\w{2})?\.md$/i.test(filename)
}

export function isSourceArticleFilename(filename: string): boolean {
  return (
    (filename.endsWith(".zh.md") || (filename.endsWith(".md") && !filename.endsWith(".en.md"))) &&
    !isReservedArticlePath(filename) &&
    !isReadmeLocaleFile(filename)
  )
}

export function isTranslationArticleFilename(filename: string): boolean {
  return (
    filename.endsWith(".en.md") && !isReservedArticlePath(filename) && !isReadmeLocaleFile(filename)
  )
}

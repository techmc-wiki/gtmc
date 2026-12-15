import fs from "fs"
import path from "path"

import { loadArticleEditExclusions, loadAuthorAliases } from "./articles/config"
import {
  parseSourceReadmeFrontMatter,
  parseSourceFrontMatter,
  parseTranslationReadmeFrontMatter,
  parseTranslationFrontMatter,
  type SourceReadmeFrontMatter,
  type SourceFrontMatter,
  type TranslationReadmeFrontMatter,
  type TranslationFrontMatter,
} from "./articles/frontmatter-parser"
import {
  getArticleAuthors,
  getArticleDates,
  getTranslationProvenance,
} from "./articles/git-metadata"
import { manifestPath } from "./articles/layout"
import { shouldSkipArticleFile } from "./articles/skip-flag"
import {
  SOURCE_README_FALLBACK_FILE_NAME,
  SOURCE_README_FILE_NAME,
  TRANSLATION_README_FILE_NAME,
  isReadmeLocaleFile,
  isReservedArticlePath,
  isSourceArticleFilename,
  isTranslationArticleFilename,
} from "./articles/source-files"
import { SOURCE_ARTICLE_LOCALE, type ArticleEntry, type ArticleManifest } from "./articles/types"
import { generateArticlePeople } from "./generate-article-people"
import type { BuildLogger } from "./logger"
import { buildManifestPreview } from "./manifest-preview"

export interface ArticleManifestOptions {
  articlesPath: string
  dataDir: string
  configDir: string
  getArticlesCommitUrl(revision: string): string
  logger: BuildLogger
}

function parseSourceMetadata(
  content: string,
  isReadme: boolean,
): SourceFrontMatter | SourceReadmeFrontMatter {
  const parsed = isReadme ? parseSourceReadmeFrontMatter(content) : parseSourceFrontMatter(content)
  return parsed.frontmatter
}

function parseTranslationMetadata(
  content: string,
  isReadme: boolean,
): TranslationFrontMatter | TranslationReadmeFrontMatter {
  const parsed = isReadme
    ? parseTranslationReadmeFrontMatter(content)
    : parseTranslationFrontMatter(content)
  return parsed.frontmatter
}

function isExplicitlySkippedFile(filePath: string): boolean {
  return shouldSkipArticleFile(fs.readFileSync(filePath, "utf-8"))
}

function getParentSlug(slug: string): string | undefined {
  const parts = slug.split("/")
  if (parts.length <= 1) return undefined
  return parts.slice(0, -1).join("/")
}

function resolveSourceSlug(slugPrefix: string, articleSlug: string): string {
  if (slugPrefix === "") return articleSlug
  return slugPrefix === articleSlug ? articleSlug : `${slugPrefix}/${articleSlug}`
}

function slugsToPath(segments: string[], length: number): string[] {
  return segments.slice(0, length)
}

async function processSourceFile(
  filePath: string,
  relPath: string,
  slug: string,
  isFolder: boolean,
  parentSlug: string | undefined,
  repoCwd: string,
  articleEditExclusions: string[],
  aliases: Map<string, string>,
): Promise<Partial<ArticleEntry>> {
  const content = fs.readFileSync(filePath, "utf-8")

  let fm: SourceFrontMatter | SourceReadmeFrontMatter
  try {
    fm = parseSourceMetadata(content, isFolder)
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error)
    if (errMsg.includes("unknown key")) {
      throw new Error(`${relPath}: ${errMsg}`, { cause: error })
    }
    throw error
  }

  const [{ author, coAuthors }, { created, lastmod }] = await Promise.all([
    getArticleAuthors(repoCwd, relPath, articleEditExclusions, aliases),
    getArticleDates(repoCwd, relPath, articleEditExclusions),
  ])
  const chapterTitle = "chapter-title" in fm ? fm["chapter-title"] : undefined
  const introTitle = "intro-title" in fm ? fm["intro-title"] : undefined

  const entry: Partial<ArticleEntry> = {
    filePath: relPath,
    slug,
    titleByLocale: "title" in fm ? { [SOURCE_ARTICLE_LOCALE]: fm.title } : {},
    availableLocales: [SOURCE_ARTICLE_LOCALE],
    localizedFilePaths: { [SOURCE_ARTICLE_LOCALE]: relPath },
    chapterTitleByLocale: chapterTitle ? { [SOURCE_ARTICLE_LOCALE]: chapterTitle } : {},
    introTitleByLocale: introTitle ? { [SOURCE_ARTICLE_LOCALE]: introTitle } : {},
    descriptionByLocale:
      "description" in fm && fm.description ? { [SOURCE_ARTICLE_LOCALE]: fm.description } : {},
    hasIntro: !!introTitle,
    index: fm.index,
    isFolder,
    isAppendix: "appendix" in fm && fm.appendix === true,
    isPreface: /(^|\/)preface(\/|$)/i.test(slug) || /^preface\.zh\.md$/i.test(relPath),
    parentSlug,
    author: author || undefined,
    coAuthors: coAuthors.length > 0 ? coAuthors : undefined,
    created: created || undefined,
    lastmodByLocale: lastmod ? { [SOURCE_ARTICLE_LOCALE]: lastmod } : {},
    translatedFromRevisionByLocale: {},
    translationFreshnessByLocale: {},
    translationStatusByLocale: {},
    isAdvanced: "is-advanced" in fm ? fm["is-advanced"] : undefined,
    isRevising: fm.revising,
  }

  if ("banner" in fm && fm.banner) {
    entry.bannerByLocale = { [SOURCE_ARTICLE_LOCALE]: fm.banner }
  }

  return entry
}

function readSlugFromFile(filePath: string): string {
  const content = fs.readFileSync(filePath, "utf-8")
  return parseSourceMetadata(content, isReadmeLocaleFile(path.basename(filePath))).slug
}

function tryReadSlugFromFile(filePath: string): string | null {
  try {
    return readSlugFromFile(filePath) || null
  } catch {
    return null
  }
}

export async function generateArticleManifest({
  articlesPath,
  dataDir,
  configDir,
  getArticlesCommitUrl,
  logger,
}: ArticleManifestOptions): Promise<void> {
  const ARTICLES_PATH = articlesPath
  const OUTPUT_FILE = manifestPath(dataDir)
  const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  const MAX_DEPTH = 3

  function reportValidationError(message: string): void {
    logger.error("manifest.validation.failed", {}, message)
  }

  function getParentSlugFromRelPath(relPath: string): string {
    const segments = path.dirname(relPath).split(path.sep).filter(Boolean)
    const slugs: string[] = []

    for (const segment of segments) {
      const readmeZhPath = path.join(
        ARTICLES_PATH,
        ...slugsToPath(segments, slugs.length),
        segment,
        SOURCE_README_FILE_NAME,
      )
      const readmePath = path.join(
        ARTICLES_PATH,
        ...slugsToPath(segments, slugs.length),
        segment,
        SOURCE_README_FALLBACK_FILE_NAME,
      )
      const readmeSource = fs.existsSync(readmeZhPath)
        ? readmeZhPath
        : fs.existsSync(readmePath)
          ? readmePath
          : null

      if (!readmeSource) continue

      const slug = tryReadSlugFromFile(readmeSource)
      if (slug) slugs.push(slug)
    }

    return slugs.join("/")
  }

  async function processTranslationFile(
    filePath: string,
    relPath: string,
    repoCwd: string,
    articleEditExclusions: string[],
    manifest: ArticleManifest,
  ): Promise<void> {
    const content = fs.readFileSync(filePath, "utf-8")
    const isReadme = isReadmeLocaleFile(path.basename(filePath))
    const fm = parseTranslationMetadata(content, isReadme)

    const dirPath = path.dirname(filePath)
    const translatesPath = path.join(dirPath, fm.translates)

    if (!fs.existsSync(translatesPath)) {
      throw new Error(`${relPath}: translates field points to non-existent file: ${fm.translates}`)
    }

    const translatesRelPath = path.relative(ARTICLES_PATH, translatesPath)
    const sourceContent = fs.readFileSync(translatesPath, "utf-8")
    const sourceIsReadme = isReadmeLocaleFile(path.basename(translatesPath))
    let sourceFm: SourceFrontMatter | SourceReadmeFrontMatter
    try {
      sourceFm = parseSourceMetadata(sourceContent, sourceIsReadme)
    } catch (error) {
      throw new Error(
        `${relPath}: source frontmatter invalid in ${translatesRelPath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      )
    }
    const sourceSlug = sourceFm.slug
    const sourceParentSlug = getParentSlugFromRelPath(translatesRelPath)
    const resolvedSourceSlug = sourceIsReadme
      ? sourceParentSlug
      : resolveSourceSlug(sourceParentSlug, sourceSlug)

    const entry = manifest[resolvedSourceSlug]
    if (!entry) {
      throw new Error(`${relPath}: source slug "${resolvedSourceSlug}" not found in manifest`)
    }

    const { lastmod } = await getArticleDates(repoCwd, relPath, articleEditExclusions)

    if (!entry.availableLocales.includes("en")) {
      entry.availableLocales.push("en")
    }
    entry.localizedFilePaths.en = relPath

    if ("title" in fm && fm.title) entry.titleByLocale.en = fm.title
    const chapterTitle = "chapter-title" in fm ? fm["chapter-title"] : undefined
    const introTitle = "intro-title" in fm ? fm["intro-title"] : undefined

    if (chapterTitle) entry.chapterTitleByLocale.en = chapterTitle
    if (introTitle) {
      entry.introTitleByLocale.en = introTitle
      entry.hasIntro = true
    }
    if ("description" in fm && fm.description) {
      entry.descriptionByLocale.en = fm.description
    }
    if ("banner" in fm && fm.banner) {
      if (!entry.bannerByLocale) entry.bannerByLocale = {}
      entry.bannerByLocale.en = fm.banner
    }

    if (lastmod) entry.lastmodByLocale.en = lastmod

    const provenance = await getTranslationProvenance(repoCwd, relPath, translatesRelPath)
    if (!provenance) {
      entry.translationFreshnessByLocale.en = "unknown"
      return
    }

    entry.translatedFromRevisionByLocale.en = provenance.translatedFromRevision
    entry.translationFreshnessByLocale.en = provenance.commitLag > 0 ? "stale" : "fresh"
    entry.translationStatusByLocale ??= {}
    entry.translationStatusByLocale.en = {
      translatedFromRevision: provenance.translatedFromRevision,
      latestOriginalRevision: provenance.latestOriginalRevision,
      commitLag: provenance.commitLag,
      dayLag: provenance.dayLag,
      latestOriginalCommitUrl: getArticlesCommitUrl(provenance.latestOriginalRevision),
    }
  }

  async function processDirectory(
    dirPath: string,
    relFromArticles: string,
    slugPrefix: string,
    depth: number,
    manifest: ArticleManifest,
    repoCwd: string,
    articleEditExclusions: string[],
    aliases: Map<string, string>,
  ): Promise<boolean> {
    let hasError = false

    const entries = fs.readdirSync(dirPath, { withFileTypes: true })

    const readmeZh = entries.find((e) => e.isFile() && e.name === SOURCE_README_FILE_NAME)
    const readmeFallback = entries.find(
      (e) => e.isFile() && e.name === SOURCE_README_FALLBACK_FILE_NAME,
    )
    const readmeSource = readmeZh || readmeFallback

    if (readmeSource) {
      const readmePath = path.join(dirPath, readmeSource.name)
      if (isExplicitlySkippedFile(readmePath)) {
        return false
      }
      const readmeSlug = tryReadSlugFromFile(readmePath)

      if (readmeSlug) {
        const parentSlug = getParentSlug(slugPrefix)
        try {
          const entry = await processSourceFile(
            readmePath,
            `${relFromArticles}/${readmeSource.name}`,
            slugPrefix,
            true,
            parentSlug,
            repoCwd,
            articleEditExclusions,
            aliases,
          )
          manifest[slugPrefix] = entry as ArticleEntry
        } catch (error) {
          reportValidationError(
            `Error: ${error instanceof Error ? error.message : String(error)}\n`,
          )
          hasError = true
        }
      }
    }

    const sourceFiles = entries.filter(
      (e) =>
        e.isFile() &&
        isSourceArticleFilename(e.name) &&
        !isExplicitlySkippedFile(path.join(dirPath, e.name)),
    )

    const sourceFileJobs: Array<{
      sourcePath: string
      relPath: string
      compositeSlug: string
      parentSlug: string | undefined
    }> = []
    for (const sourceFile of sourceFiles) {
      const sourcePath = path.join(dirPath, sourceFile.name)
      const relPath = `${relFromArticles}/${sourceFile.name}`

      const articleSlug = tryReadSlugFromFile(sourcePath)
      if (!articleSlug) {
        logger.warn("manifest.file.skipped", { reason: "missing-slug" }, `articles/${relPath}`)
        continue
      }

      if (!SLUG_REGEX.test(articleSlug)) {
        reportValidationError(
          `Error: Invalid slug format "${articleSlug}" in: articles/${relPath}\n`,
        )
        hasError = true
        continue
      }

      const compositeSlug = resolveSourceSlug(slugPrefix, articleSlug)
      const parentSlug = getParentSlug(compositeSlug)
      sourceFileJobs.push({ sourcePath, relPath, compositeSlug, parentSlug })
    }

    const sourceFileResults = await Promise.all(
      sourceFileJobs.map(async ({ sourcePath, relPath, compositeSlug, parentSlug }) => {
        try {
          const entry = await processSourceFile(
            sourcePath,
            relPath,
            compositeSlug,
            false,
            parentSlug,
            repoCwd,
            articleEditExclusions,
            aliases,
          )
          return { compositeSlug, entry: entry as ArticleEntry, error: false }
        } catch (error) {
          reportValidationError(
            `Error: ${error instanceof Error ? error.message : String(error)}\n`,
          )
          return { compositeSlug, entry: null, error: true }
        }
      }),
    )
    for (const result of sourceFileResults) {
      if (result.entry) {
        manifest[result.compositeSlug] = result.entry
      }
      if (result.error) hasError = true
    }

    const readmeEn = entries.find((e) => e.isFile() && e.name === TRANSLATION_README_FILE_NAME)
    if (
      readmeEn &&
      manifest[slugPrefix] &&
      !isExplicitlySkippedFile(path.join(dirPath, readmeEn.name))
    ) {
      const readmePath = path.join(dirPath, readmeEn.name)
      try {
        await processTranslationFile(
          readmePath,
          `${relFromArticles}/${readmeEn.name}`,
          repoCwd,
          articleEditExclusions,
          manifest,
        )
      } catch (error) {
        reportValidationError(`Error: ${error instanceof Error ? error.message : String(error)}\n`)
        hasError = true
      }
    }

    const enFiles = entries.filter(
      (e) =>
        e.isFile() &&
        isTranslationArticleFilename(e.name) &&
        !isExplicitlySkippedFile(path.join(dirPath, e.name)),
    )

    const enFileResults = await Promise.all(
      enFiles.map(async (enFile) => {
        const enPath = path.join(dirPath, enFile.name)
        const relPath = `${relFromArticles}/${enFile.name}`

        try {
          await processTranslationFile(enPath, relPath, repoCwd, articleEditExclusions, manifest)
          return false
        } catch (error) {
          reportValidationError(
            `Error: ${error instanceof Error ? error.message : String(error)}\n`,
          )
          return true
        }
      }),
    )
    if (enFileResults.some(Boolean)) hasError = true

    const subDirs = entries.filter((e) => e.isDirectory() && !isReservedArticlePath(e.name))

    const subDirJobs: Array<() => Promise<boolean>> = []
    for (const subDirEntry of subDirs) {
      const subDirPath = path.join(dirPath, subDirEntry.name)
      const subRelPath = `${relFromArticles}/${subDirEntry.name}`

      if (depth >= MAX_DEPTH) {
        reportValidationError(
          `Error: Directory nesting exceeds maximum depth of ${MAX_DEPTH}: articles/${subRelPath}\n`,
        )
        hasError = true
        continue
      }

      const subReadmeZhPath = path.join(subDirPath, SOURCE_README_FILE_NAME)
      const subReadmePath = path.join(subDirPath, SOURCE_README_FALLBACK_FILE_NAME)
      const subReadmeExists = fs.existsSync(subReadmeZhPath)
        ? subReadmeZhPath
        : fs.existsSync(subReadmePath)
          ? subReadmePath
          : null

      if (!subReadmeExists) continue
      if (isExplicitlySkippedFile(subReadmeExists)) continue

      const subSlug = tryReadSlugFromFile(subReadmeExists)
      if (!subSlug) {
        if (depth < 1) {
          reportValidationError(
            `Error: Empty slug not allowed in top-level folder: articles/${subRelPath}/README.zh.md\n`,
          )
          hasError = true
          continue
        }
        subDirJobs.push(() =>
          processDirectory(
            subDirPath,
            subRelPath,
            slugPrefix,
            depth + 1,
            manifest,
            repoCwd,
            articleEditExclusions,
            aliases,
          ),
        )
        continue
      }

      if (!SLUG_REGEX.test(subSlug)) {
        reportValidationError(
          `Error: Invalid slug format "${subSlug}" in: articles/${subRelPath}/README.zh.md\n`,
        )
        hasError = true
        continue
      }

      const subSlugPrefix = resolveSourceSlug(slugPrefix, subSlug)
      subDirJobs.push(() =>
        processDirectory(
          subDirPath,
          subRelPath,
          subSlugPrefix,
          depth + 1,
          manifest,
          repoCwd,
          articleEditExclusions,
          aliases,
        ),
      )
    }

    const subDirResults = await Promise.all(subDirJobs.map((job) => job()))
    if (subDirResults.some(Boolean)) hasError = true

    return hasError
  }

  let manifest: ArticleManifest = {}
  let hasError = false

  if (!fs.existsSync(ARTICLES_PATH)) {
    reportValidationError(`Error: articles/ directory not found at ${ARTICLES_PATH}\n`)
    throw new Error("Article manifest generation failed")
  }

  const [articleEditExclusions, aliases] = await Promise.all([
    loadArticleEditExclusions(configDir),
    loadAuthorAliases(configDir),
  ])

  const topLevelFolders = fs
    .readdirSync(ARTICLES_PATH, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !isReservedArticlePath(e.name))
    .map((e) => e.name)

  const folderJobs: Array<{
    folderPath: string
    folderName: string
    folderSlug: string
  }> = []
  for (const folderName of topLevelFolders) {
    const folderPath = path.join(ARTICLES_PATH, folderName)
    const readmeZhPath = path.join(folderPath, SOURCE_README_FILE_NAME)
    const readmePath = path.join(folderPath, SOURCE_README_FALLBACK_FILE_NAME)
    const readmeExists = fs.existsSync(readmeZhPath)
      ? readmeZhPath
      : fs.existsSync(readmePath)
        ? readmePath
        : null

    if (!readmeExists) {
      continue
    }

    if (isExplicitlySkippedFile(readmeExists)) continue

    let folderSlug: string
    try {
      folderSlug = readSlugFromFile(readmeExists)
    } catch (error) {
      reportValidationError(
        `Error: articles/${folderName}/README.zh.md: ${error instanceof Error ? error.message : String(error)}\n`,
      )
      hasError = true
      continue
    }

    if (!folderSlug) {
      reportValidationError(
        `Error: Missing slug in folder README: articles/${folderName}/README.zh.md\n`,
      )
      hasError = true
      continue
    }

    if (!SLUG_REGEX.test(folderSlug)) {
      reportValidationError(
        `Error: Invalid slug format "${folderSlug}" in: articles/${folderName}/README.zh.md\n`,
      )
      hasError = true
      continue
    }

    folderJobs.push({ folderPath, folderName, folderSlug })
  }

  const folderResults = await Promise.all(
    folderJobs.map(({ folderPath, folderName, folderSlug }) =>
      processDirectory(
        folderPath,
        folderName,
        folderSlug,
        1,
        manifest,
        ARTICLES_PATH,
        articleEditExclusions,
        aliases,
      ),
    ),
  )
  if (folderResults.some(Boolean)) hasError = true

  const rootFiles = fs
    .readdirSync(ARTICLES_PATH, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        isSourceArticleFilename(e.name) &&
        !isExplicitlySkippedFile(path.join(ARTICLES_PATH, e.name)),
    )
    .map((e) => e.name)

  const rootFileJobs: Array<{
    rootFilePath: string
    rootFile: string
    rawSlug: string
  }> = []
  const skippedRootFilesWithoutSlugs: string[] = []
  for (const rootFile of rootFiles) {
    const rootFilePath = path.join(ARTICLES_PATH, rootFile)
    const rawSlug = tryReadSlugFromFile(rootFilePath)

    if (!rawSlug) {
      skippedRootFilesWithoutSlugs.push(`articles/${rootFile}`)
      continue
    }

    if (!SLUG_REGEX.test(rawSlug)) {
      reportValidationError(`Error: Invalid slug format "${rawSlug}" in: articles/${rootFile}\n`)
      hasError = true
      continue
    }

    rootFileJobs.push({ rootFilePath, rootFile, rawSlug })
  }

  if (skippedRootFilesWithoutSlugs.length > 0) {
    logger.warn(
      "manifest.files.skipped",
      { count: skippedRootFilesWithoutSlugs.length, reason: "missing-slug" },
      skippedRootFilesWithoutSlugs.map((file) => `• ${file}`).join("\n"),
    )
  }

  const rootFileResults = await Promise.all(
    rootFileJobs.map(async ({ rootFilePath, rootFile, rawSlug }) => {
      try {
        const entry = await processSourceFile(
          rootFilePath,
          rootFile,
          rawSlug,
          false,
          undefined,
          ARTICLES_PATH,
          articleEditExclusions,
          aliases,
        )
        return { rawSlug, entry: entry as ArticleEntry, error: false }
      } catch (error) {
        reportValidationError(`Error: ${error instanceof Error ? error.message : String(error)}\n`)
        return { rawSlug, entry: null, error: true }
      }
    }),
  )
  for (const result of rootFileResults) {
    if (result.entry) {
      manifest[result.rawSlug] = result.entry
    }
    if (result.error) hasError = true
  }

  const rootEnFiles = fs
    .readdirSync(ARTICLES_PATH, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        isTranslationArticleFilename(e.name) &&
        !isExplicitlySkippedFile(path.join(ARTICLES_PATH, e.name)),
    )
    .map((e) => e.name)

  const rootEnFileResults = await Promise.all(
    rootEnFiles.map(async (rootEnFile) => {
      const rootEnPath = path.join(ARTICLES_PATH, rootEnFile)
      try {
        await processTranslationFile(
          rootEnPath,
          rootEnFile,
          ARTICLES_PATH,
          articleEditExclusions,
          manifest,
        )
        return false
      } catch (error) {
        reportValidationError(`Error: ${error instanceof Error ? error.message : String(error)}\n`)
        return true
      }
    }),
  )
  if (rootEnFileResults.some(Boolean)) hasError = true

  if (hasError) {
    reportValidationError("\nArticle manifest generation failed due to validation errors above.\n")
    throw new Error("Article manifest generation failed")
  }

  const outputDir = path.dirname(OUTPUT_FILE)
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true })
  }

  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(manifest, null, 2) + "\n")
  await generateArticlePeople({ configDir, dataDir, manifest })

  const entryCount = Object.keys(manifest).length
  const entries = Object.values(manifest)
  const includeStructure = process.env.GTMC_LOG_DETAIL === "1"
  logger.event(
    "manifest.generated",
    {
      entry_count: entryCount,
      folder_count: entries.filter((entry) => entry.isFolder).length,
      output: OUTPUT_FILE,
    },
    includeStructure
      ? buildManifestPreview(manifest, {
          articlesPath: ARTICLES_PATH,
          outputFile: OUTPUT_FILE,
          maxDepth: MAX_DEPTH,
        })
      : undefined,
  )
}

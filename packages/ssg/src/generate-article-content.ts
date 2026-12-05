import { createHash } from "crypto"
import fs from "fs"
import path from "path"

import type { Root } from "hast"
import rehypeRaw from "rehype-raw"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"
import { visit } from "unist-util-visit"

import { resolveArticleAssetKey } from "./articles/article-asset-path"
import { artifactFilename } from "./articles/content"
import type { ArticleContentArtifact } from "./articles/content"
import {
  parseSourceReadmeFrontMatter,
  parseSourceFrontMatter,
  parseTranslationReadmeFrontMatter,
  parseTranslationFrontMatter,
} from "./articles/frontmatter-parser"
import type {
  SourceReadmeFrontMatter,
  SourceFrontMatter,
  TranslationReadmeFrontMatter,
  TranslationFrontMatter,
} from "./articles/frontmatter-parser"
import type { ArticleEntry } from "./articles/types"
import type { BuildLogger } from "./logger"
import { analyzeJavaCodeReferences } from "./markdown/code-provenance.server"

export interface ArticleContentOptions {
  articlesPath: string
  dataDir: string
  articleAssetDir: string
  production: boolean
  logger: BuildLogger
}

const IMAGE_SOURCE_PROCESSOR = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)

/** Image sources in rendered order, covering Markdown and raw `<img>` HTML. */
function collectImageSources(markdown: string): string[] {
  const tree = IMAGE_SOURCE_PROCESSOR.runSync(IMAGE_SOURCE_PROCESSOR.parse(markdown)) as Root
  const sources: string[] = []

  visit(tree, "element", (node) => {
    if (node.tagName !== "img") return
    const src = node.properties?.src
    if (typeof src === "string") sources.push(src)
  })

  return sources
}

function decodeAssetSource(src: string): string {
  try {
    return decodeURI(src)
  } catch {
    return src
  }
}

export async function generateArticleContent({
  articlesPath,
  dataDir,
  articleAssetDir,
  production,
  logger,
}: ArticleContentOptions): Promise<void> {
  const OUTPUT_DIR = path.join(dataDir, "articles")
  const TEMP_DIR = path.join(dataDir, "articles.tmp")
  const PUBLIC_ARTICLE_ASSET_DIR = articleAssetDir
  const ARTICLES_PATH = articlesPath
  const IS_PRODUCTION = production

  const ARTICLE_ASSET_URL_PREFIX = "/article-assets"
  const assetUrlsByKey = new Map<string, string>()

  /**
   * Copies a local article asset to `public/article-assets/<hash>/<key>` and
   * returns its immutable public URL. The hash is derived from the bytes, so a
   * changed file always gets a new URL and the URL can be cached forever.
   */
  function publishArticleAsset(key: string): string | null {
    const cachedUrl = assetUrlsByKey.get(key)
    if (cachedUrl) return cachedUrl

    let bytes: Buffer
    try {
      bytes = fs.readFileSync(path.join(ARTICLES_PATH, key))
    } catch {
      return null
    }

    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8)
    const targetPath = path.join(PUBLIC_ARTICLE_ASSET_DIR, hash, key)

    const relativeTargetPath = path.relative(PUBLIC_ARTICLE_ASSET_DIR, targetPath)
    if (
      relativeTargetPath === ".." ||
      relativeTargetPath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeTargetPath)
    ) {
      return null
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true })
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, bytes)
    }

    const url = `${ARTICLE_ASSET_URL_PREFIX}/${hash}/${key
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/")}`
    assetUrlsByKey.set(key, url)
    return url
  }

  function collectArticleAssets(
    content: string,
    articleFilePath: string,
    bannerSrc: string | undefined,
  ): Record<string, string> {
    const assets: Record<string, string> = {}
    const sources = bannerSrc
      ? [...collectImageSources(content), bannerSrc]
      : collectImageSources(content)

    for (const src of sources) {
      const key = resolveArticleAssetKey(decodeAssetSource(src), articleFilePath)
      if (!key || assets[key]) continue

      const url = publishArticleAsset(key)
      if (url) {
        assets[key] = url
      } else {
        logger.error("article-content.asset.missing", { article: articleFilePath, asset: src }, key)
      }
    }

    return assets
  }

  let generatedCount = 0
  let errorCount = 0

  if (fs.existsSync(TEMP_DIR)) {
    fs.rmSync(TEMP_DIR, { recursive: true })
  }
  fs.mkdirSync(TEMP_DIR, { recursive: true })

  if (fs.existsSync(PUBLIC_ARTICLE_ASSET_DIR)) {
    fs.rmSync(PUBLIC_ARTICLE_ASSET_DIR, { recursive: true })
  }

  const entries = Object.values(
    JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf-8")) as Record<
      string,
      ArticleEntry
    >,
  )
  const renderJobs: Array<() => Promise<void>> = []

  for (const entry of entries) {
    if (!entry.filePath.endsWith(".md") || (entry.isFolder && !entry.hasIntro)) {
      continue
    }

    for (const [locale, localizedPath] of Object.entries(entry.localizedFilePaths)) {
      const sourcePath = path.join(ARTICLES_PATH, localizedPath)

      const localeDir = path.join(TEMP_DIR, locale)
      fs.mkdirSync(localeDir, { recursive: true })
      const filename = `${artifactFilename(entry.slug)}.json`
      const tempOutputPath = path.join(localeDir, filename)

      let fileContent: string
      try {
        fileContent = fs.readFileSync(sourcePath, "utf-8")
      } catch {
        logger.error(
          "article-content.source.read-failed",
          {
            locale,
            slug: entry.slug,
          },
          sourcePath,
        )
        errorCount++
        if (IS_PRODUCTION) {
          throw new Error("Article content generation failed")
        }
        continue
      }

      renderJobs.push(async () => {
        const rendered = await renderArtifact(entry, locale, fileContent, tempOutputPath)
        if (rendered) {
          generatedCount++
        } else {
          errorCount++
          if (IS_PRODUCTION) {
            throw new Error("Article content generation failed")
          }
        }
      })
    }
  }

  await Promise.all(renderJobs.map((job) => job()))

  if (fs.existsSync(OUTPUT_DIR)) {
    fs.rmSync(OUTPUT_DIR, { recursive: true })
  }
  fs.renameSync(TEMP_DIR, OUTPUT_DIR)

  logger.event("article-content.generated", {
    generated_count: generatedCount,
  })

  if (errorCount > 0) {
    throw new Error("Article content generation failed")
  }

  async function renderArtifact(
    entry: ArticleEntry,
    locale: string,
    fileContent: string,
    outputPath: string,
  ): Promise<Record<string, unknown> | null> {
    let artifactContent: string
    let frontmatter: Record<string, unknown>

    if (locale === "zh") {
      let fm: SourceFrontMatter | SourceReadmeFrontMatter
      try {
        const parsed = entry.isFolder
          ? parseSourceReadmeFrontMatter(fileContent)
          : parseSourceFrontMatter(fileContent)
        fm = parsed.frontmatter
        artifactContent = parsed.content
      } catch (error) {
        logger.error(
          "article-content.frontmatter.parse-failed",
          { locale, slug: entry.slug, type: "source" },
          String(error),
        )
        return null
      }

      const chapterTitle = "chapter-title" in fm ? fm["chapter-title"] : undefined
      const introTitle = "intro-title" in fm ? fm["intro-title"] : undefined
      frontmatter = {
        ...("title" in fm && { title: fm.title }),
        ...(chapterTitle && {
          "chapter-title": chapterTitle,
        }),
        ...(introTitle && { "intro-title": introTitle }),
        ...("description" in fm && fm.description && { description: fm.description }),
        index: fm.index,
        ...("is-advanced" in fm &&
          fm["is-advanced"] !== undefined && {
            "is-advanced": fm["is-advanced"],
          }),
        ...("banner" in fm && fm.banner && { banner: fm.banner }),
        author: entry.author || undefined,
        coAuthors: entry.coAuthors || undefined,
        created: entry.created || undefined,
        lastmod: entry.lastmodByLocale.zh || undefined,
      }
    } else if (locale === "en") {
      let fm: TranslationFrontMatter | TranslationReadmeFrontMatter
      try {
        const parsed = entry.isFolder
          ? parseTranslationReadmeFrontMatter(fileContent)
          : parseTranslationFrontMatter(fileContent)
        fm = parsed.frontmatter
        artifactContent = parsed.content
      } catch (error) {
        logger.error(
          "article-content.frontmatter.parse-failed",
          { locale, slug: entry.slug, type: "translation" },
          String(error),
        )
        return null
      }

      const chapterTitle = "chapter-title" in fm ? fm["chapter-title"] : undefined
      const introTitle = "intro-title" in fm ? fm["intro-title"] : undefined
      frontmatter = {
        ...("title" in fm && fm.title && { title: fm.title }),
        ...(chapterTitle && {
          "chapter-title": chapterTitle,
        }),
        ...(introTitle && { "intro-title": introTitle }),
        ...("description" in fm && fm.description && { description: fm.description }),
        ...("banner" in fm && fm.banner && { banner: fm.banner }),
        translatedFromRevision: entry.translatedFromRevisionByLocale.en,
        translationFreshness: entry.translationFreshnessByLocale.en || undefined,
        created: entry.created || undefined,
        lastmod: entry.lastmodByLocale.en || undefined,
        index: entry.index >= 0 ? entry.index : undefined,
        ...(entry.isAdvanced !== undefined && {
          isAdvanced: entry.isAdvanced,
        }),
        author: entry.author || undefined,
        coAuthors: entry.coAuthors || undefined,
        ...(!("banner" in fm && fm.banner) &&
          entry.bannerByLocale?.zh && { banner: entry.bannerByLocale.zh }),
      }
    } else {
      return null
    }

    let codeReferences
    try {
      codeReferences = analyzeJavaCodeReferences(artifactContent)
    } catch (error) {
      logger.error(
        "article-content.code-provenance.invalid",
        { locale, slug: entry.slug },
        String(error),
      )
      return null
    }

    const artifact: ArticleContentArtifact = {
      content: artifactContent,
      frontmatter,
      codeReferences,
      assets: collectArticleAssets(
        artifactContent,
        entry.localizedFilePaths[locale] ?? "",
        (frontmatter.banner as { src?: string } | undefined)?.src,
      ),
      ...(locale === "en" && entry.translationStatusByLocale?.en
        ? { translationStatus: entry.translationStatusByLocale.en }
        : {}),
    }

    fs.writeFileSync(outputPath, JSON.stringify(artifact, null, 2) + "\n")

    return frontmatter
  }
}

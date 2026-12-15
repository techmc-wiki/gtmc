import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  ARTICLE_ARTIFACTS_DIR_NAME,
  ARTICLE_ASSETS_DIR_NAME,
  MANIFEST_FILE_NAME,
  PEOPLE_DATA_FILE_NAME,
  SEARCH_DOCUMENTS_DIR_NAME,
} from "@gtmc/preprocess/articles/paths"

import { workspacePath } from "@/lib/workspace-paths"

import { createLogger } from "./logger"

const logger = createLogger("content-cache")

const CACHE_DIRECTORY = path.resolve(
  process.cwd(),
  process.env.GTMC_CONTENT_CACHE_DIR ?? ".next/cache/gtmc-content",
)
const CACHE_ENTRY_FILENAME = /^[0-9a-f]{64}\.(?:tar\.gz|json)$/

const GENERATED_ARTIFACTS = [
  `data/${MANIFEST_FILE_NAME}`,
  `data/${ARTICLE_ARTIFACTS_DIR_NAME}`,
  "data/microtiming-index.json",
  "data/glossary.json",
  "data/glossary-summary.json",
  `data/${PEOPLE_DATA_FILE_NAME}`,
  `data/${SEARCH_DOCUMENTS_DIR_NAME}`,
  "data/contributing",
  `public/${ARTICLE_ASSETS_DIR_NAME}`,
  "public/schematics",
  "public/ponder-assets",
  "public/ponder",
  "public/microtiming-assets",
] as const

const GENERATED_ARTIFACT_DIRECTORIES: Record<string, true> = {
  [`data/${ARTICLE_ARTIFACTS_DIR_NAME}`]: true,
  [`data/${SEARCH_DOCUMENTS_DIR_NAME}`]: true,
  "data/contributing": true,
  [`public/${ARTICLE_ASSETS_DIR_NAME}`]: true,
  "public/schematics": true,
  "public/ponder-assets": true,
  "public/ponder": true,
  "public/microtiming-assets": true,
}

// Generator inputs, relative to the app directory (apps/web).
const CONTENT_GENERATOR_FILES: string[] = [
  "package.json",
  "tsconfig.json",
  "i18n/routing.ts",
  "lib/workspace-paths.ts",
  "public/pack.zip",
]

// Generator inputs that live at the workspace root, not under apps/web. The
// lockfile is shared by the whole monorepo, so a dependency bump anywhere must
// invalidate the content cache. The root contribution guide is staged into
// `data/contributing`, so its edits must invalidate the cache as well.
const WORKSPACE_GENERATOR_FILES: string[] = [
  "pnpm-lock.yaml",
  "CONTRIBUTING.md",
  "packages/ponder/package.json",
  "packages/microtiming/package.json",
  "packages/preprocess/package.json",
  "packages/preprocess/tsconfig.json",
]

const GENERATOR_ENVIRONMENT_VARIABLES = [
  "GITHUB_ARTICLES_REPO_OWNER",
  "GITHUB_ARTICLES_REPO_NAME",
  "GITHUB_GLOSSARY_REPO_OWNER",
  "GITHUB_GLOSSARY_REPO_NAME",
  "GITHUB_GLOSSARY_FORK_REPO_OWNER",
  "GITHUB_GLOSSARY_FORK_REPO_NAME",
] as const

// Every script is hashed, including this cache module, so a change to how
// content is generated, cached, or restored can never reuse an old archive.
const CONTENT_GENERATOR_DIRECTORIES: string[] = [
  "scripts",
  "../../packages/ponder/src",
  "../../packages/ponder/data",
  "../../packages/microtiming/src",
  "../../packages/preprocess/src",
  "lib/articles",
  "lib/content",
  "lib/github",
  "lib/glossary",
  "lib/git",
  "lib/markdown",
  "lib/microtiming",
  "lib/ponder",
  "lib/schematic",
]

const ARCHIVE_PARENT_DIRECTORIES = new Set<string>()
for (const artifact of GENERATED_ARTIFACTS) {
  let parent = path.posix.dirname(artifact)
  while (parent !== ".") {
    ARCHIVE_PARENT_DIRECTORIES.add(parent)
    parent = path.posix.dirname(parent)
  }
}

export interface ContentArtifactCache {
  readonly key: string
  readonly archivePath: string
  readonly manifestPath: string
}

interface ContentArtifactCacheManifest {
  readonly key: string
  readonly artifacts: readonly string[]
  readonly nodeVersion: string
}

interface TarResult {
  readonly ok: boolean
  readonly output: string
}

function getCacheId(cache: ContentArtifactCache): string {
  return cache.key.slice(0, 12)
}

function pruneStaleCacheEntries(currentKey: string): void {
  try {
    if (!fs.existsSync(CACHE_DIRECTORY)) return
    for (const entry of fs.readdirSync(CACHE_DIRECTORY)) {
      if (!CACHE_ENTRY_FILENAME.test(entry) || entry.startsWith(`${currentKey}.`)) {
        continue
      }
      fs.rmSync(path.join(CACHE_DIRECTORY, entry), { force: true })
    }
  } catch (error) {
    logger.warn("content-cache.prune", { outcome: "failed" }, String(error))
  }
}

/**
 * A declared input that no longer exists means the input lists went stale, so
 * the key would silently stop covering it. That is a code error, not an
 * environment one, so it fails the build instead of disabling the cache.
 */
function assertGeneratorInputsExist(): void {
  const missing = [
    ...[...CONTENT_GENERATOR_FILES, ...CONTENT_GENERATOR_DIRECTORIES].filter(
      (relativePath) => !fs.existsSync(path.join(process.cwd(), relativePath)),
    ),
    ...WORKSPACE_GENERATOR_FILES.filter(
      (relativePath) => !fs.existsSync(workspacePath(relativePath)),
    ).map((relativePath) => `workspace:${relativePath}`),
  ]
  if (missing.length > 0) {
    throw new Error(`[content-cache] Declared generator inputs are missing: ${missing.join(", ")}`)
  }
}

function listContentGeneratorFiles(): string[] {
  const files: string[] = [...CONTENT_GENERATOR_FILES]

  for (const relativeDirectory of CONTENT_GENERATOR_DIRECTORIES) {
    const pendingDirectories: string[] = [relativeDirectory]
    while (pendingDirectories.length > 0) {
      const currentDirectory = pendingDirectories.pop()
      if (!currentDirectory) continue

      const entries = fs
        .readdirSync(path.join(process.cwd(), currentDirectory), {
          withFileTypes: true,
        })
        .toSorted((left, right) => left.name.localeCompare(right.name))

      for (const entry of entries) {
        const relativePath = path.join(currentDirectory, entry.name)
        if (entry.isDirectory()) {
          pendingDirectories.push(relativePath)
          continue
        }
        if (!entry.isFile() || entry.name.endsWith(".test.ts")) {
          continue
        }
        files.push(relativePath)
      }
    }
  }

  return files.toSorted()
}

function readSubmoduleRevision(...submodule: string[]): string {
  const result = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: workspacePath(...submodule),
    encoding: "utf-8",
  })
  if (result.status !== 0) {
    throw new Error(
      `Unable to read ${submodule.join("/")} revision: ${result.stderr || result.error?.message || "unknown error"}`,
    )
  }
  return result.stdout.trim()
}

function hasEveryGeneratedArtifact(root: string): string | null {
  for (const relativePath of GENERATED_ARTIFACTS) {
    const absolutePath = path.join(root, relativePath)
    const exists = fs.existsSync(absolutePath)
    if (!exists) return relativePath

    const stats = fs.statSync(absolutePath)
    if (GENERATED_ARTIFACT_DIRECTORIES[relativePath]) {
      if (!stats.isDirectory()) return relativePath
    } else if (!stats.isFile()) {
      return relativePath
    }
  }

  return null
}

function runTar(arguments_: string[]): TarResult {
  const result = spawnSync("tar", arguments_, {
    cwd: process.cwd(),
    encoding: "utf-8",
  })
  if (result.status !== 0) {
    const detail = result.stderr || result.error?.message || "unknown error"
    return { ok: false, output: detail.trim() }
  }
  return { ok: true, output: result.stdout }
}

function validateArchiveEntries(entries: string[]): string | null {
  const expectedDirectories = Object.keys(GENERATED_ARTIFACT_DIRECTORIES)
  for (const entry of entries) {
    const normalizedEntry = entry.replace(/\/+$/, "")
    const normalizedPath = path.posix.normalize(normalizedEntry)
    if (
      normalizedPath === "." ||
      path.posix.isAbsolute(normalizedPath) ||
      normalizedPath === ".." ||
      normalizedPath.startsWith("../")
    ) {
      return entry
    }

    const isExpectedArtifact = GENERATED_ARTIFACTS.includes(
      normalizedPath as (typeof GENERATED_ARTIFACTS)[number],
    )
    const isParentDirectory = ARCHIVE_PARENT_DIRECTORIES.has(normalizedPath)
    const isNestedArtifact = expectedDirectories.some((directory) =>
      normalizedPath.startsWith(`${directory}/`),
    )
    if (!isExpectedArtifact && !isParentDirectory && !isNestedArtifact) {
      return entry
    }
  }

  return null
}

export function createContentArtifactCache(): ContentArtifactCache | null {
  assertGeneratorInputsExist()
  try {
    const hash = createHash("sha256")
    hash.update(`node:${process.versions.node}\n`)
    hash.update(`articles:${readSubmoduleRevision("content", "articles")}\n`)
    hash.update(`glossary:${readSubmoduleRevision("content", "glossary")}\n`)

    for (const relativePath of listContentGeneratorFiles()) {
      hash.update(`${relativePath}\0`)
      hash.update(fs.readFileSync(path.join(process.cwd(), relativePath)))
      hash.update("\0")
    }

    for (const relativePath of WORKSPACE_GENERATOR_FILES) {
      hash.update(`workspace:${relativePath}\0`)
      hash.update(fs.readFileSync(workspacePath(relativePath)))
      hash.update("\0")
    }

    for (const name of GENERATOR_ENVIRONMENT_VARIABLES) {
      hash.update(`env:${name}\0`)
      hash.update(process.env[name] ?? "")
      hash.update("\0")
    }

    const key = hash.digest("hex")
    return {
      key,
      archivePath: path.join(CACHE_DIRECTORY, `${key}.tar.gz`),
      manifestPath: path.join(CACHE_DIRECTORY, `${key}.json`),
    }
  } catch (error) {
    logger.warn("content-cache.disabled", {}, String(error))
    return null
  }
}

export function restoreContentArtifacts(cache: ContentArtifactCache): boolean {
  try {
    if (!fs.existsSync(cache.archivePath) || !fs.existsSync(cache.manifestPath)) {
      logger.event("content-cache.restore", {
        outcome: "miss",
        reason: "not-found",
      })
      return false
    }

    const manifest = JSON.parse(
      fs.readFileSync(cache.manifestPath, "utf-8"),
    ) as ContentArtifactCacheManifest
    const expectedArtifacts = [...GENERATED_ARTIFACTS]
    if (
      manifest.key !== cache.key ||
      manifest.nodeVersion !== process.versions.node ||
      JSON.stringify(manifest.artifacts) !== JSON.stringify(expectedArtifacts)
    ) {
      logger.warn("content-cache.restore", {
        outcome: "miss",
        reason: "invalid-manifest",
      })
      return false
    }

    const listing = runTar(["-tzf", cache.archivePath])
    if (!listing.ok) {
      logger.warn(
        "content-cache.restore",
        { outcome: "miss", reason: "unreadable" },
        listing.output,
      )
      return false
    }

    const unexpectedEntry = validateArchiveEntries(listing.output.split("\n").filter(Boolean))
    if (unexpectedEntry) {
      logger.warn(
        "content-cache.restore",
        {
          outcome: "miss",
          reason: "unexpected-entry",
        },
        unexpectedEntry,
      )
      return false
    }

    const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "gtmc-content-cache-"))
    try {
      const extracted = runTar(["-xzf", cache.archivePath, "-C", temporaryDirectory])
      if (!extracted.ok) {
        logger.warn(
          "content-cache.restore",
          { outcome: "miss", reason: "extract-failed" },
          extracted.output,
        )
        return false
      }

      const missingArtifact = hasEveryGeneratedArtifact(temporaryDirectory)
      if (missingArtifact) {
        logger.warn(
          "content-cache.restore",
          { outcome: "miss", reason: "missing-artifact" },
          missingArtifact,
        )
        return false
      }

      for (const relativePath of GENERATED_ARTIFACTS) {
        const sourcePath = path.join(temporaryDirectory, relativePath)
        const targetPath = path.join(process.cwd(), relativePath)
        if (GENERATED_ARTIFACT_DIRECTORIES[relativePath]) {
          fs.rmSync(targetPath, { recursive: true, force: true })
        } else {
          fs.rmSync(targetPath, { force: true })
        }
        fs.mkdirSync(path.dirname(targetPath), { recursive: true })
        fs.cpSync(sourcePath, targetPath, { recursive: true })
      }
    } finally {
      fs.rmSync(temporaryDirectory, { recursive: true, force: true })
    }

    pruneStaleCacheEntries(cache.key)

    logger.event("content-cache.restore", {
      cache_id: getCacheId(cache),
      outcome: "hit",
    })
    return true
  } catch (error) {
    logger.warn("content-cache.restore", { outcome: "miss", reason: "exception" }, String(error))
    return false
  }
}

export function saveContentArtifacts(cache: ContentArtifactCache): void {
  try {
    const missingArtifact = hasEveryGeneratedArtifact(process.cwd())
    if (missingArtifact) {
      logger.warn(
        "content-cache.save",
        { outcome: "skipped", reason: "missing-artifact" },
        missingArtifact,
      )
      return
    }

    fs.mkdirSync(CACHE_DIRECTORY, { recursive: true })
    const temporaryArchivePath = `${cache.archivePath}.${process.pid}.tmp`
    const temporaryManifestPath = `${cache.manifestPath}.${process.pid}.tmp`
    try {
      const archived = runTar(["-czf", temporaryArchivePath, ...GENERATED_ARTIFACTS])
      if (!archived.ok) {
        logger.warn(
          "content-cache.save",
          { outcome: "failed", reason: "archive-failed" },
          archived.output,
        )
        return
      }

      const manifest: ContentArtifactCacheManifest = {
        key: cache.key,
        artifacts: GENERATED_ARTIFACTS,
        nodeVersion: process.versions.node,
      }
      fs.writeFileSync(temporaryManifestPath, `${JSON.stringify(manifest)}\n`, "utf-8")
      fs.renameSync(temporaryArchivePath, cache.archivePath)
      fs.renameSync(temporaryManifestPath, cache.manifestPath)
      pruneStaleCacheEntries(cache.key)
      logger.event("content-cache.save", {
        cache_id: getCacheId(cache),
        outcome: "saved",
      })
    } finally {
      fs.rmSync(temporaryArchivePath, { force: true })
      fs.rmSync(temporaryManifestPath, { force: true })
    }
  } catch (error) {
    logger.warn("content-cache.save", { outcome: "failed", reason: "exception" }, String(error))
  }
}

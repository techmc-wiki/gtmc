// eslint-disable-next-line import/no-unassigned-import -- Keep GitHub credentials out of browser bundles.
import "server-only"
import { resolveArticleAssetKey } from "@gtmc/preprocess/articles/article-asset-path"
import { isReservedArticlePath } from "@gtmc/preprocess/articles/source-files"
import { z } from "zod"

import { encodeSlug } from "@/lib/articles/slug-resolver"
import { ARTICLES_GITHUB_URL, ARTICLES_REPOSITORY } from "@/lib/articles/source"

const PR_NUMBER_PATTERN = /^[1-9]\d{0,9}$/
const PR_LINK_PREFIX = `${ARTICLES_GITHUB_URL}/pull/`.toLowerCase()

export function parseArticlePullRequest(input: string): number | null {
  const value = input.trim()
  const number = value.toLowerCase().startsWith(PR_LINK_PREFIX)
    ? value.slice(PR_LINK_PREFIX.length).split(/[/?#]/, 1)[0]
    : value.replace(/^#/, "")
  return PR_NUMBER_PATTERN.test(number) ? Number(number) : null
}

const sha = z.string().regex(/^[a-f0-9]{40}$/)
const pull = z.object({
  number: z.number(),
  title: z.string(),
  changed_files: z.number().int().nonnegative(),
  base: z.object({
    repo: z.object({
      full_name: z
        .string()
        .refine((name) => name.toLowerCase() === ARTICLES_REPOSITORY.toLowerCase()),
      private: z.literal(false),
    }),
  }),
  head: z.object({
    sha,
    repo: z.object({
      full_name: z.string().regex(/^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i),
      private: z.literal(false),
    }),
  }),
})
const files = z.array(z.object({ filename: z.string(), status: z.string(), sha: z.string() }))
const presentChanges: Record<string, true> = {
  added: true,
  modified: true,
  renamed: true,
  changed: true,
  copied: true,
}
const file = z.object({
  type: z.literal("file"),
  path: z.string(),
  sha,
  size: z.number(),
  encoding: z.string(),
  content: z.string(),
})

export interface PullRequestPreview {
  number: number
  title: string
  repository: string
  revision: string
  paths: Set<string>
  truncated: boolean
  article?: { path: string; text: string }
}

type Failure = "missing" | "unavailable" | "too-large" | "changed"

// Only the GitHub API receives credentials. Never follow a redirect or return its error body.
async function github<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | "missing" | "unavailable"> {
  const token = process.env.GITHUB_PUBLIC_REPO_PAT
  try {
    const response = await fetch(`https://api.github.com/repos/${path}`, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Accept: "application/vnd.github+json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    })
    if (response.status === 404 || response.status === 422) return "missing"
    if (!response.ok) return "unavailable"
    const result = schema.safeParse(await response.json())
    return result.success ? result.data : "missing"
  } catch (error) {
    if (
      error instanceof TypeError ||
      error instanceof SyntaxError ||
      error instanceof DOMException
    ) {
      return "unavailable"
    }
    throw error
  }
}

function validSegment(part: string): boolean {
  return part.length > 0 && !part.startsWith(".") && !/[\p{Cc}\\/:%?#]/u.test(part)
}

function isArticle(path: string, segments = path.split("/")): boolean {
  return /\.md$/i.test(path) && !isReservedArticlePath(path) && segments.every(validSegment)
}

export async function getPullRequestPreview(
  number: string,
  path?: string[],
): Promise<PullRequestPreview | Failure> {
  if (!PR_NUMBER_PATTERN.test(number)) return "missing"

  // Next can leave catch-all segments encoded. Keep their boundaries so %2F cannot add a directory.
  let segments = path
  if (path?.some((part) => part.includes("%"))) {
    try {
      segments = path.map((part) => decodeURIComponent(part))
    } catch {
      return "missing"
    }
  }
  const requested = segments?.join("/")
  if (segments && (!requested || !isArticle(requested, segments))) return "missing"

  const endpoint = `${ARTICLES_REPOSITORY}/pulls/${number}`
  const pr = await github(endpoint, pull)
  if (typeof pr === "string") return pr
  if (pr.number !== Number(number)) return "missing"

  // GitHub caps the PR files endpoint at 3,000 files, including non-Markdown changes.
  const count = Math.min(pr.changed_files, 3000)
  const paths = new Set<string>()
  let expectedBlob: string | undefined
  for (let page = 1; page <= Math.ceil(count / 100); page++) {
    const changes = await github(`${endpoint}/files?per_page=100&page=${page}`, files)
    if (typeof changes === "string") return changes
    for (const change of changes) {
      if (!Object.hasOwn(presentChanges, change.status) || !isArticle(change.filename)) continue
      paths.add(change.filename)
      if (change.filename === requested) expectedBlob = change.sha
    }
  }

  const preview: PullRequestPreview = {
    number: pr.number,
    title: pr.title,
    repository: pr.head.repo.full_name,
    revision: pr.head.sha,
    paths,
    truncated: count < pr.changed_files,
  }
  if (!requested) return preview
  if (!expectedBlob) return "missing"

  // The source may be in a fork. Resolve the exact commit, never its moving branch or a raw_url.
  const source = await github(
    `${preview.repository}/contents/${encodeSlug(requested)}?ref=${preview.revision}`,
    file,
  )
  if (typeof source === "string") return source
  if (source.path !== requested || source.sha !== expectedBlob) return "changed"
  if (source.size > 1024 * 1024 || source.encoding !== "base64") return "too-large"
  preview.article = {
    path: requested,
    text: Buffer.from(source.content, "base64").toString("utf8"),
  }
  return preview
}

export function previewUrl(locale: string, number: number, path?: string): string {
  const index = `/${locale}/preview/pr/${number}`
  return path ? `${index}/${encodeSlug(path)}` : index
}

function resolveFile(url: string, article: string): string | null {
  if (url.trim() !== url || /^(?:\/\/|[a-z][a-z\d+.-]*:)|[\\\p{Cc}]|%(?:2f|5c|2e)/iu.test(url)) {
    return null
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(url)
  } catch {
    return null
  }
  if (decoded.trim() !== decoded || decoded.startsWith("//")) return null
  const key = resolveArticleAssetKey(decoded, article)
  return key && key.split("/").every(validSegment) ? key : null
}

export function createPreviewUrlTransform(
  preview: PullRequestPreview,
  article: string,
  locale: string,
) {
  return (url: string, key: string): string | undefined => {
    if (key === "src") {
      const path = resolveFile(url, article)
      if (!path || !/\.(?:png|jpe?g|gif|webp|avif)$/i.test(path)) return
      return `https://raw.githubusercontent.com/${preview.repository}/${preview.revision}/${encodeSlug(path)}`
    }
    if (key !== "href") return
    if (/^https:\/\//i.test(url) && URL.canParse(url)) {
      const external = new URL(url)
      return external.username || external.password ? undefined : external.href
    }
    const hash = url.indexOf("#")
    const anchor = hash === -1 ? "" : `#preview-${url.slice(hash + 1)}`
    if (hash === 0) return anchor
    const path = resolveFile(hash === -1 ? url : url.slice(0, hash), article)
    if (!path || !isArticle(path)) return
    if (preview.paths.has(path)) return previewUrl(locale, preview.number, path) + anchor
    return `https://github.com/${preview.repository}/blob/${preview.revision}/${encodeSlug(path)}`
  }
}

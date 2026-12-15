import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import {
  collectContributorHistory,
  type GitHubCommitHistory,
  type GitHubHistoryResult,
  type RepositoryContributorStats,
} from "@/lib/github/contributor-history"
import { resolveGithubToken } from "@/lib/github/tokens"

import { createLogger } from "./lib/logger"

const logger = createLogger("repository-contributors")
const OUTPUT_PATH = join(process.cwd(), "data", "repository-contributor-stats.json")
const CACHE_PATH = join(process.cwd(), ".next", "cache", "repository-contributors", "stats.json")
const GITHUB_GRAPHQL_URL = "https://api.github.com/graphql"
const COMMIT_MARKER = "__GTMC_COMMIT__"
const FIELD_SEPARATOR = "\u001f"
// Stats computed by different code must never be reused, so the cache record is
// keyed on the sources that produce them.
const GENERATOR_HASH = createHash("sha256")
  .update(readFileSync(join(process.cwd(), "scripts", "generate-repository-contributor-stats.ts")))
  .update("\0")
  .update(readFileSync(join(process.cwd(), "lib", "github", "contributor-history.ts")))
  .digest("hex")

type GitHubHistoryPage = {
  data?: {
    repository?: {
      defaultBranchRef?: {
        target?: {
          history?: Omit<GitHubCommitHistory, "nodes"> & {
            nodes?: GitHubCommitHistory["nodes"]
          }
          oid?: string
        }
      }
    }
  }
  errors?: Array<{ message: string }>
}

interface CachedContributorStats {
  repository: string
  generator: string
  revision: string
  stats: RepositoryContributorStats
}

type LocalCommitActivity = {
  authorName: string
  authorEmail: string
  linesChanged: number
  hasChanges: boolean
}

const HISTORY_QUERY = `
  query RepositoryContributorActivity(
    $owner: String!
    $name: String!
    $cursor: String
    $pageSize: Int!
    $includeActivity: Boolean!
  ) {
    repository(owner: $owner, name: $name) {
      defaultBranchRef {
        target {
          ... on Commit {
            oid
            history(first: $pageSize, after: $cursor) {
              nodes @include(if: $includeActivity) {
                additions
                deletions
                changedFilesIfAvailable
                author {
                  user {
                    login
                  }
                }
                parents(first: 2) {
                  totalCount
                }
              }
              pageInfo {
                hasNextPage
                endCursor
              }
            }
          }
        }
      }
    }
  }
`

function getRepositoryFromEnvironment(): string | null {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY

  const owner = process.env.VERCEL_GIT_REPO_OWNER_SLUG
  const name = process.env.VERCEL_GIT_REPO_SLUG
  return owner && name ? `${owner}/${name}` : null
}

function getRepositoryFromPackage(): string | null {
  try {
    const packageMetadata = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8"),
    ) as { repository?: string | { url?: string } }
    const repository = packageMetadata.repository
    const url = typeof repository === "string" ? repository : repository?.url
    if (!url) return null
    return /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(url)?.[1] ?? null
  } catch {
    return null
  }
}

function getRepositoryFromRemote(): string | null {
  try {
    const remote = execFileSync("git", ["config", "--get", "remote.origin.url"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(remote)?.[1] ?? null
  } catch {
    return null
  }
}

function getGitHubToken(): string | null {
  const environmentToken = resolveGithubToken()
  if (environmentToken) return environmentToken

  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

function isRepositoryContributorStats(value: unknown): value is RepositoryContributorStats {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }

  return Object.values(value).every(
    (contributor) =>
      typeof contributor === "object" &&
      contributor !== null &&
      !Array.isArray(contributor) &&
      typeof contributor.commits === "number" &&
      Number.isFinite(contributor.commits) &&
      typeof contributor.linesChanged === "number" &&
      Number.isFinite(contributor.linesChanged),
  )
}

function loadCachedContributorStats(repository: string): CachedContributorStats | null {
  try {
    const cached = JSON.parse(readFileSync(CACHE_PATH, "utf8")) as unknown
    if (typeof cached !== "object" || cached === null || Array.isArray(cached)) {
      return null
    }

    const {
      repository: cachedRepository,
      generator: cachedGenerator,
      revision: cachedRevision,
      stats,
    } = cached as CachedContributorStats
    if (
      cachedRepository !== repository ||
      cachedGenerator !== GENERATOR_HASH ||
      typeof cachedRevision !== "string" ||
      !cachedRevision ||
      !isRepositoryContributorStats(stats)
    ) {
      return null
    }
    return cached as CachedContributorStats
  } catch {
    return null
  }
}

function saveCachedContributorStats(
  repository: string,
  revision: string,
  stats: RepositoryContributorStats,
): void {
  mkdirSync(dirname(CACHE_PATH), { recursive: true })
  const temporaryPath = `${CACHE_PATH}.${process.pid}.tmp`
  try {
    const cached: CachedContributorStats = {
      repository,
      generator: GENERATOR_HASH,
      revision,
      stats,
    }
    writeFileSync(temporaryPath, `${JSON.stringify(cached)}\n`)
    renameSync(temporaryPath, CACHE_PATH)
  } finally {
    rmSync(temporaryPath, { force: true })
  }
}

function getNoreplyLogin(email: string): string | null {
  return /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(email)?.[1] ?? null
}

function loadLocalContributorStats(): RepositoryContributorStats {
  const output = execFileSync(
    "git",
    [
      "log",
      "--no-merges",
      `--format=${COMMIT_MARKER}%x1f%aN%x1f%aE`,
      "--numstat",
      "--no-renames",
      "HEAD",
      "--",
      ".",
      ":(exclude)articles",
      ":(exclude)glossary",
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
  const commits: LocalCommitActivity[] = []
  let current: LocalCommitActivity | null = null

  for (const line of output.split("\n")) {
    if (line.startsWith(`${COMMIT_MARKER}${FIELD_SEPARATOR}`)) {
      const [, authorName = "", authorEmail = ""] = line.split(FIELD_SEPARATOR)
      current = { authorName, authorEmail, linesChanged: 0, hasChanges: false }
      commits.push(current)
      continue
    }
    if (!current) continue

    const match = /^(\d+|-)\t(\d+|-)\t/.exec(line)
    if (!match) continue
    current.hasChanges = true
    current.linesChanged +=
      (match[1] === "-" ? 0 : Number(match[1])) + (match[2] === "-" ? 0 : Number(match[2]))
  }

  const loginByAuthorName = new Map<string, string>()
  for (const commit of commits) {
    const login = getNoreplyLogin(commit.authorEmail)
    if (login) loginByAuthorName.set(commit.authorName, login)
  }

  const stats: RepositoryContributorStats = {}
  for (const commit of commits) {
    if (!commit.hasChanges) continue
    const login =
      getNoreplyLogin(commit.authorEmail) ??
      loginByAuthorName.get(commit.authorName) ??
      commit.authorName
    const key = login.trim().toLocaleLowerCase("en-US")
    if (!key) continue
    const contributor = stats[key] ?? { commits: 0, linesChanged: 0 }
    contributor.commits += 1
    contributor.linesChanged += commit.linesChanged
    stats[key] = contributor
  }

  return stats
}

async function fetchHistoryPage(
  owner: string,
  name: string,
  cursor: string | null,
  token: string,
  pageSize = 100,
  includeActivity = true,
): Promise<GitHubHistoryResult> {
  const response = await fetch(GITHUB_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      query: HISTORY_QUERY,
      variables: { owner, name, cursor, pageSize, includeActivity },
    }),
  })
  if (!response.ok) {
    throw new Error(`GitHub GraphQL returned HTTP ${response.status}`)
  }

  const payload = (await response.json()) as GitHubHistoryPage
  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message).join("; "))
  }

  const target = payload.data?.repository?.defaultBranchRef?.target
  const revision = target?.oid
  const history = target?.history
  if (!revision || !history || (includeActivity && !history.nodes)) {
    throw new Error("GitHub returned no default-branch commit history")
  }
  return { revision, history: { ...history, nodes: history.nodes ?? [] } }
}

async function loadContributorStats(
  repository: string,
  token: string,
): Promise<RepositoryContributorStats> {
  const [owner, name, ...rest] = repository.split("/")
  if (!owner || !name || rest.length > 0) {
    throw new Error(`Invalid GitHub repository: ${repository}`)
  }

  const cached = loadCachedContributorStats(repository)
  // An unchanged revision needs only its first commit, not 100 expensive diffs.
  const initial = await fetchHistoryPage(owner, name, null, token, cached ? 1 : 100)
  if (cached?.revision === initial.revision) {
    logger.event("repository-contributors.cache", { outcome: "hit" })
    return cached.stats
  }

  const { stats, pageCount } = await collectContributorHistory(initial, (cursor, includeActivity) =>
    fetchHistoryPage(owner, name, cursor, token, 100, includeActivity),
  )
  const sorted = Object.fromEntries(
    Object.entries(stats).toSorted(([left], [right]) => left.localeCompare(right)),
  )
  saveCachedContributorStats(repository, initial.revision, sorted)
  logger.event("repository-contributors.cache", { outcome: "miss" })
  logger.event("repository-contributors.fetched", { page_count: pageCount })
  return sorted
}

async function main(): Promise<void> {
  const repository =
    getRepositoryFromEnvironment() ?? getRepositoryFromPackage() ?? getRepositoryFromRemote()
  if (!repository) throw new Error("Unable to determine the GitHub repository")

  const token = getGitHubToken()
  if (!token && (process.env.CI === "true" || process.env.VERCEL === "1")) {
    throw new Error("GitHub authentication is required; set GITHUB_PUBLIC_REPO_PAT")
  }

  if (!token) {
    logger.warn("repository-contributors.local-fallback", {
      reason: "authentication-unavailable",
    })
  }
  const stats = token ? await loadContributorStats(repository, token) : loadLocalContributorStats()
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true })
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(stats, null, 2)}\n`)
  logger.event("repository-contributors.generated", {
    contributor_count: Object.keys(stats).length,
    repository,
  })
}

main().catch((error: unknown) => {
  logger.error("repository-contributors.failed", {}, String(error))
  process.exit(1)
})

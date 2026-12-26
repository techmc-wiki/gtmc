import { z } from "zod"

import { ARTICLES_REPOSITORY } from "@/lib/articles/source"
import { fetchPublicGithub, isGithubReadError } from "@/lib/github/public-api"
import { GLOSSARY_REPOSITORY } from "@/lib/glossary/source"

const searchResult = z.object({
  incomplete_results: z.boolean(),
  items: z.array(
    z.object({
      number: z.number().int().positive(),
      title: z.string(),
      state: z.enum(["open", "closed"]),
      draft: z.boolean().optional(),
      updated_at: z.string(),
      repository_url: z.string(),
      pull_request: z.object({ merged_at: z.string().nullish() }),
    }),
  ),
})

type SearchResult = z.infer<typeof searchResult>
type SearchItem = SearchResult["items"][number]

export interface Contribution {
  kind: "article" | "glossary"
  number: number
  title: string
  status: "open" | "draft" | "merged" | "closed"
  changesRequested: boolean
  updatedAt: string
  url: string
  editorUrl: string
}

export interface RecentContributions {
  items: Contribution[]
  /** False when GitHub could not say which open pull requests need changes. */
  reviewsKnown: boolean
}

const repositories = [
  { kind: "article", name: ARTICLES_REPOSITORY },
  { kind: "glossary", name: GLOSSARY_REPOSITORY },
] as const

// GitHub can return a different letter case from the configured repository name.
function findRepository(item: SearchItem) {
  const url = item.repository_url.toLowerCase()
  return repositories.find(({ name }) => url.endsWith(`/repos/${name.toLowerCase()}`))
}

async function searchPullRequests(
  login: string,
  filter: string,
  limit: number,
): Promise<SearchResult | null> {
  const scope = repositories.map(({ name }) => `repo:${name}`).join(" ")
  const query = new URLSearchParams({
    // The server credential may see private repositories. Search public ones only.
    q: `is:pr is:public author:${login} ${scope}${filter}`,
    sort: "updated",
    order: "desc",
    per_page: String(limit),
  })
  try {
    const response = await fetchPublicGithub(`search/issues?${query}`, 5000)
    if (!response.ok) return null
    const result = searchResult.safeParse(await response.json())
    return result.success ? result.data : null
  } catch (error) {
    if (isGithubReadError(error)) return null
    throw error
  }
}

/** Returns null when GitHub cannot be searched, which differs from having no pull requests. */
export async function getRecentContributions(login: string): Promise<RecentContributions | null> {
  const recent = await searchPullRequests(login, "", 10)
  if (!recent || (recent.incomplete_results && recent.items.length === 0)) return null

  // Search has a low rate limit, so ask about reviews only when an answer can matter.
  const hasOpen = recent.items.some(({ state }) => state === "open")
  const reviews = hasOpen
    ? await searchPullRequests(login, " is:open review:changes_requested", 100)
    : null
  const changesRequested = new Set(
    reviews?.items.map((item) => `${findRepository(item)?.name}#${item.number}`),
  )

  const items = recent.items.flatMap((item): Contribution[] => {
    const repository = findRepository(item)
    if (!repository) return []
    const { kind, name } = repository
    const { number, title, state, draft, updated_at: updatedAt } = item
    const path = `${name}/pull/${number}`
    let status: Contribution["status"] = draft ? "draft" : "open"
    if (state === "closed") status = item.pull_request.merged_at ? "merged" : "closed"
    return [
      {
        kind,
        number,
        title,
        status,
        changesRequested: state === "open" && changesRequested.has(`${name}#${number}`),
        updatedAt,
        url: `https://github.com/${path}`,
        editorUrl: `https://github.dev/${path}`,
      },
    ]
  })
  return { items, reviewsKnown: !hasOpen || reviews?.incomplete_results === false }
}

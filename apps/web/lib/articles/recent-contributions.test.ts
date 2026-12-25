import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"

import { GLOSSARY_REPOSITORY } from "@/lib/glossary/source"

import { getRecentContributions } from "./recent-contributions"

const articlePr = {
  number: 42,
  title: "Clock speed",
  state: "open",
  draft: false,
  updated_at: "2026-12-24T16:44:22Z",
  // GitHub returns this repository in lowercase.
  repository_url: "https://api.github.com/repos/techmc-wiki/articles",
  pull_request: { merged_at: null as string | null },
}
const glossaryPr = {
  ...articlePr,
  repository_url: `https://api.github.com/repos/${GLOSSARY_REPOSITORY}`,
}

const fetch = vi.fn<typeof globalThis.fetch>()

function respond(items: (typeof articlePr)[], incomplete = false) {
  fetch.mockResolvedValueOnce(Response.json({ incomplete_results: incomplete, items }))
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetch)
})

afterEach(() => {
  fetch.mockReset()
  vi.unstubAllGlobals()
})

test("keeps equal PR numbers in different repositories apart", async () => {
  respond([{ ...articlePr, draft: true }, glossaryPr])
  respond([articlePr])

  expect(await getRecentContributions("alice")).toMatchObject({
    reviewsKnown: true,
    items: [
      {
        kind: "article",
        status: "draft",
        changesRequested: true,
        url: "https://github.com/techmc-wiki/Articles/pull/42",
        editorUrl: "https://github.dev/techmc-wiki/Articles/pull/42",
      },
      {
        kind: "glossary",
        status: "open",
        changesRequested: false,
        editorUrl: `https://github.dev/${GLOSSARY_REPOSITORY}/pull/42`,
      },
    ],
  })
})

test("separates merged from closed PRs without spending a review search", async () => {
  respond([
    { ...articlePr, state: "closed", pull_request: { merged_at: "2026-12-24T12:48:36Z" } },
    { ...articlePr, number: 41, state: "closed", draft: true },
  ])

  const result = await getRecentContributions("alice")
  expect(result?.items.map(({ status }) => status)).toEqual(["merged", "closed"])
  expect(fetch).toHaveBeenCalledTimes(1)
})

test("keeps the list but marks reviews unknown when the review search fails or is partial", async () => {
  respond([articlePr])
  fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
  expect(await getRecentContributions("alice")).toMatchObject({
    reviewsKnown: false,
    items: [{ number: 42, changesRequested: false }],
  })

  respond([articlePr])
  respond([], true)
  expect(await getRecentContributions("alice")).toMatchObject({ reviewsKnown: false })
})

test("does not report an unreachable or partial search as an empty history", async () => {
  fetch.mockRejectedValueOnce(new TypeError("fetch failed"))
  expect(await getRecentContributions("alice")).toBeNull()

  fetch.mockResolvedValueOnce(new Response(null, { status: 422 }))
  expect(await getRecentContributions("alice")).toBeNull()

  respond([], true)
  expect(await getRecentContributions("alice")).toBeNull()

  respond([])
  expect(await getRecentContributions("alice")).toEqual({ items: [], reviewsKnown: true })
})

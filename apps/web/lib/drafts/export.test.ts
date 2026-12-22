import { strFromU8, unzipSync } from "fflate"
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"

import { GET } from "@/app/api/draft/[id]/export/route"
import { type ArticleDraft, newDraftFields } from "@/lib/drafts/store"

const store = vi.hoisted(() => ({
  user: "owner",
  blobs: new Map<string, string | Uint8Array<ArrayBuffer>>(),
  reads: new Array<string>(),
}))

vi.mock("@/lib/auth", () => ({
  auth: () => (store.user ? { user: { id: store.user } } : null),
}))
vi.mock("@vercel/blob", () => ({
  async get(key: string) {
    store.reads.push(key)
    const body = store.blobs.get(key)
    if (body === undefined) return null
    return { stream: new Response(body).body, blob: { etag: "etag" } }
  },
}))

const draftKey = "drafts/owner/article.json"
const origin = "https://www.techmc.wiki"
const prefix = "draft-assets/owner/article/"

function save(...files: [string, string][]) {
  const draft: ArticleDraft = {
    ...newDraftFields("owner"),
    id: "article",
    kind: "article",
    baseMainSha: null,
    activeFileId: "0",
    files: files.map(([filePath, content], i) => ({ id: String(i), filePath, content })),
    folders: [],
  }
  store.blobs.set(draftKey, JSON.stringify(draft))
}

function download(id = "article") {
  return GET(new Request(`${origin}/api/draft/${id}/export`), { params: Promise.resolve({ id }) })
}

async function extract() {
  const response = await download()
  expect(response.status).toBe(200)
  expect(response.headers.get("Cache-Control")).toContain("no-store")
  expect(response.headers.get("Content-Type")).toBe("application/zip")
  expect(response.headers.get("Content-Disposition")).toMatch(/^attachment;.*\.zip"$/)
  return unzipSync(new Uint8Array(await response.arrayBuffer()))
}

beforeEach(() => {
  vi.stubEnv("DRAFT_BLOB_STORE_ID", "private-test-store")
  store.user = "owner"
  store.reads.length = 0
  store.blobs.clear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("private article export", () => {
  test("only looks up the authenticated user's article, never a glossary or an arbitrary key", async () => {
    save(["secret.md", "private"])
    store.user = ""
    expect((await download()).status).toBe(401)
    store.user = "other"
    expect((await download("../owner/article")).status).toBe(400)
    const denied = await download()
    expect(denied.status).toBe(404)
    expect(denied.headers.get("Cache-Control")).toContain("no-store")
    expect(store.reads).toEqual(["drafts/other/article.json"])

    store.user = "owner"
    store.blobs.set(
      draftKey,
      JSON.stringify({
        ...newDraftFields("owner"),
        id: "article",
        kind: "glossary",
        operations: [],
      }),
    )
    expect((await download()).status).toBe(404)
  })

  test("keeps every version, including unsaved files, even when extraction is case-insensitive", async () => {
    save(
      ["", "new"],
      ["untitled.md", "saved"],
      ["  ", ""],
      ["../Guide/Topic.zh.md", "first"],
      ["/guide/Topic.zh.md", "second"],
      ["\\..\\Guide\\TOPIC.zh.md", "third"],
      ["Guide", "file named like a directory"],
      ["C:\\..\\con.txt", "device"],
      ["__proto__", "special key"],
      [".git/config", "git metadata"],
    )
    const zip = await extract()
    expect(strFromU8(zip["untitled.md"])).toBe("saved")
    expect(strFromU8(zip["untitled-2.md"])).toBe("new")
    expect(strFromU8(zip["untitled-3.md"])).toBe("")
    const extracted = new Map<string, string>()
    for (const [name, bytes] of Object.entries(zip)) {
      expect(name).not.toMatch(/[:\\]|(?:^|\/)(?:\.{1,2}|\.git|con\.txt)?(?:\/|$)/i)
      extracted.set(name.toLowerCase(), strFromU8(bytes))
    }
    expect(extracted.has("guide")).toBe(false)
    expect(extracted.get("guide/topic.zh.md")).toBe("first")
    expect(extracted.get("guide/topic-2.zh.md")).toBe("second")
    expect(extracted.get("guide/topic-3.zh.md")).toBe("third")
    expect([...extracted.values()]).toEqual(
      expect.arrayContaining([
        "file named like a directory",
        "device",
        "special key",
        "git metadata",
      ]),
    )
  })

  test("rewrites shared uploads relative to each file and resolves file and image collisions", async () => {
    const firstKey = `${prefix}11111111-1111-1111-1111-111111111111-chart 1.png`
    const secondKey = `${prefix}22222222-2222-2222-2222-222222222222-chart 1.png`
    const first = `/api/${encodeURI(firstKey)}`
    const second = `/api/${encodeURI(secondKey)}`
    const remote = `![external](https://elsewhere.example${first}) ![local](./old.png)`
    const firstBytes = new Uint8Array([0, 255, 32, 128])
    const secondBytes = new Uint8Array([255, 0, 7])
    store.blobs.set(firstKey, firstBytes)
    store.blobs.set(secondKey, secondBytes)
    save(
      [
        "Chapter A)/intro.zh.md",
        `![图](<${first}?raw=1#left> "caption")\n[other]: ${second}\n${remote}`,
      ],
      ["Chapter A)/img/chart 1.png", "saved"],
      ["Nested/B/next.md", `![same](${origin}${first})\n<img src="${second}">`],
    )
    const zip = await extract()
    expect(strFromU8(zip["Chapter A)/intro.zh.md"])).toBe(
      `![图](<img/chart%201-2.png?raw=1#left> "caption")\n[other]: img/chart%201-3.png\n${remote}`,
    )
    expect(strFromU8(zip["Nested/B/next.md"])).toBe(
      '![same](../../Chapter%20A%29/img/chart%201-2.png)\n<img src="../../Chapter%20A%29/img/chart%201-3.png">',
    )
    expect(strFromU8(zip["Chapter A)/img/chart 1.png"])).toBe("saved")
    expect(zip["Chapter A)/img/chart 1-2.png"]).toEqual(firstBytes)
    expect(zip["Chapter A)/img/chart 1-3.png"]).toEqual(secondBytes)
    expect(store.reads.toSorted()).toEqual([draftKey, firstKey, secondKey].toSorted())
  })

  test.each([
    "other/article/photo.png",
    "owner/article-2/photo.png",
    "owner/article/../other/photo.png",
    "owner/article/%2E%2E%2Fsecret",
    "owner/article/..%5Csecret",
    "owner/article/%252e%252e%252fsecret",
  ])("rejects %s before accessing any private assets", async (key) => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    save(["article.md", `![bad](/api/draft-assets/${key})`])
    const response = await download()
    expect(response.ok).toBe(false)
    expect(store.reads).toEqual([draftKey])
  })

  test("does not download a partial ZIP when a referenced blob is missing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    save(["one.md", "first"], ["two.md", `![gone](/api/${prefix}missing.png)`])
    const response = await download()
    expect(response.status).toBe(500)
    expect(response.headers.get("Cache-Control")).toContain("no-store")
    expect(response.headers.has("Content-Disposition")).toBe(false)
    expect(await response.json()).toHaveProperty("error")
  })
})

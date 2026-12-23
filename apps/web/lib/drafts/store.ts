import { BlobPreconditionFailedError, del, get, list, put } from "@vercel/blob"
import { z } from "zod"

import { ARTICLES_GITHUB_URL } from "@/lib/articles/source"
import { assertPrivateBlobIdentifier, privateBlobOptions } from "@/lib/blob-stores"
import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"
import { GLOSSARY_GITHUB_URL } from "@/lib/glossary/source"

const fileSchema = z.object({
  filePath: z.string(),
  content: z.string(),
})
const rowSchema = z.record(z.enum(GLOSSARY_COLUMNS), z.string())
export const glossaryOperationsSchema = z.array(
  z.object({
    kind: z.enum(["edit", "add", "delete"]),
    slug: z.string(),
    before: rowSchema.optional(),
    after: rowSchema.optional(),
  }),
)
const common = {
  id: z.string(),
  authorId: z.string(),
  title: z.string(),
  // Older copies can link to an existing PR. GitHub owns its current state.
  githubPrUrl: z.string().nullish(),
  githubPrNum: z.number().int().positive().nullish(),
  updatedAt: z.string().datetime(),
}
const glossaryDraftSchema = z.object({
  ...common,
  kind: z.literal("glossary"),
  operations: glossaryOperationsSchema,
})
const draftSchema = z.discriminatedUnion("kind", [
  // Historical articles are read for export and PR history, never rewritten.
  z.object({
    ...common,
    kind: z.literal("article"),
    status: z.enum(["DRAFT", "PENDING", "SUBMITTED", "MERGED", "CLOSED", "ARCHIVED"]),
    files: z.array(fileSchema),
  }),
  glossaryDraftSchema,
])
export type Draft = z.infer<typeof draftSchema>
export type ArticleDraft = Extract<Draft, { kind: "article" }>
export type GlossaryDraft = Extract<Draft, { kind: "glossary" }>
export type DraftSummary = Pick<Draft, "id" | "kind" | "title" | "updatedAt"> & {
  etag: string
  count: number
  githubPrUrl: string | null
}

export function draftPullRequestUrl({ kind, githubPrNum, githubPrUrl }: Draft) {
  if (!githubPrNum) return githubPrUrl ?? null
  const repo = kind === "article" ? ARTICLES_GITHUB_URL : GLOSSARY_GITHUB_URL
  return `${repo}/pull/${githubPrNum}`
}

function draftPath(authorId: string, id: string) {
  assertPrivateBlobIdentifier(authorId, id)
  return `drafts/${authorId}/${id}.json`
}

export async function readDraft(authorId: string, id: string) {
  const result = await get(draftPath(authorId, id), {
    ...privateBlobOptions(),
    access: "private",
    useCache: false,
  })
  if (!result) return null
  const draft = draftSchema.parse(await new Response(result.stream).json())
  if (draft.authorId !== authorId || draft.id !== id) {
    throw new Error("Invalid draft ownership")
  }
  // Compressed reads weaken the HTTP ETag; conditional writes use its strong form.
  return { draft, etag: result.blob.etag.replace(/^W\//, "") }
}

export async function writeDraft(draft: GlossaryDraft, etag?: string) {
  const blob = await put(
    draftPath(draft.authorId, draft.id),
    JSON.stringify(glossaryDraftSchema.parse(draft)),
    {
      ...privateBlobOptions(),
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
      ...(etag ? { ifMatch: etag } : {}),
    },
  )
  return blob.etag
}

export function draftAssetPrefix(authorId: string, draftId: string) {
  assertPrivateBlobIdentifier(authorId, draftId)
  return `draft-assets/${authorId}/${draftId}/`
}

export async function downloadDraftAsset(storagePath: string) {
  const blob = await get(storagePath, {
    ...privateBlobOptions(),
    access: "private",
    useCache: false,
  })
  if (!blob) throw new Error("Draft asset not found")
  return new Uint8Array(await new Response(blob.stream).arrayBuffer())
}

async function* listPages(prefix: string) {
  let cursor: string | undefined
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page needs the previous cursor
    const page = await list({ ...privateBlobOptions(), prefix, cursor })
    yield page.blobs
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
}

export async function listDrafts(authorId: string): Promise<DraftSummary[]> {
  assertPrivateBlobIdentifier(authorId)
  const prefix = `drafts/${authorId}/`
  const paths: string[] = []
  for await (const blobs of listPages(prefix)) {
    for (const blob of blobs) paths.push(blob.pathname)
  }
  const drafts = await Promise.all(
    paths.map(async (pathname) => {
      const record = await readDraft(authorId, pathname.slice(prefix.length, -5))
      if (!record) return null
      const { draft, etag } = record
      const { id, kind, title, updatedAt } = draft
      const count = kind === "article" ? draft.files.length : draft.operations.length
      return { id, kind, title, etag, githubPrUrl: draftPullRequestUrl(draft), updatedAt, count }
    }),
  )
  return drafts
    .filter((draft) => draft !== null)
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
}

export async function deleteDraft(draft: Draft, etag: string) {
  await del(draftPath(draft.authorId, draft.id), {
    ...privateBlobOptions(),
    ifMatch: etag,
  })
  if (draft.kind !== "article") return
  for await (const blobs of listPages(draftAssetPrefix(draft.authorId, draft.id))) {
    if (blobs.length) {
      await del(
        blobs.map((blob) => blob.pathname),
        privateBlobOptions(),
      )
    }
  }
}

export function requireDraftVersion(actual: string, expected: string | null | undefined) {
  if (actual !== expected) {
    throw new Error("This draft changed in another tab. Reload before trying again.")
  }
}

export function draftErrorMessage(error: unknown) {
  return error instanceof BlobPreconditionFailedError
    ? "This draft changed while saving. Reload before trying again."
    : error instanceof Error
      ? error.message
      : "Draft operation failed"
}

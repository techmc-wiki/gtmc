import { del, get, list } from "@vercel/blob"

import { privateBlobOptions } from "@/lib/blob-stores"
import { draftPath } from "@/lib/drafts/store"

export function draftAssetPrefix(authorId: string, draftId: string) {
  draftPath(authorId, draftId)
  return `draft-assets/${authorId}/${draftId}/`
}

export async function downloadDraftAsset(storagePath: string) {
  const blob = await get(storagePath, {
    ...privateBlobOptions(),
    access: "private",
    useCache: false,
  })
  if (!blob) throw new Error("Draft asset not found")
  return Buffer.from(await new Response(blob.stream).arrayBuffer())
}

export async function deleteDraftAssets(authorId: string, draftId: string) {
  let cursor: string | undefined
  do {
    // oxlint-disable-next-line no-await-in-loop -- each page needs the previous cursor
    const page = await list({
      ...privateBlobOptions(),
      prefix: draftAssetPrefix(authorId, draftId),
      cursor,
    })
    if (page.blobs.length) {
      // oxlint-disable-next-line no-await-in-loop -- finish deleting this page before advancing
      await del(
        page.blobs.map((blob) => blob.pathname),
        privateBlobOptions(),
      )
    }
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
}

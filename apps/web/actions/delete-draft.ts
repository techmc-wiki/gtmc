"use server"

import { revalidatePath } from "next/cache"

import { requireAuth } from "@/lib/auth/guards"
import {
  type Draft,
  deleteDraft,
  draftErrorMessage,
  readDraft,
  requireDraftVersion,
} from "@/lib/drafts/store"

/** `etag` is the version the user last saw. A copy saved since then is kept. */
export async function deleteDraftAction(kind: Draft["kind"], id: string, etag: string) {
  const session = await requireAuth()
  const authorId = session.user.id
  try {
    const record = await readDraft(authorId, id)
    if (!record || record.draft.kind !== kind) return { error: "Draft not found" }
    requireDraftVersion(record.etag, etag)
    await deleteDraft(record.draft, etag)
    revalidatePath("/[locale]/profile", "page")
    return { success: true }
  } catch (error) {
    return { error: draftErrorMessage(error) }
  }
}

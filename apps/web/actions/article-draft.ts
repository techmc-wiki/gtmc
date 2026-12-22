"use server"

import { revalidatePath } from "next/cache"

import { requireAuth } from "@/lib/auth/context"
import { canDeleteDraft } from "@/lib/drafts/lifecycle"
import { deleteDraftAssets } from "@/lib/drafts/storage"
import { deleteDraft, readDraft } from "@/lib/drafts/store"

export async function deleteDraftAction(revisionId: string) {
  const session = await requireAuth()
  const record = await readDraft(session.user.id, revisionId)
  if (!record || record.draft.kind !== "article") {
    throw new Error("Draft not found")
  }
  if (!canDeleteDraft(record.draft)) {
    throw new Error("Cannot delete a draft after submission has started")
  }
  await deleteDraft(record.draft, record.etag)
  await deleteDraftAssets(session.user.id, revisionId)
  revalidatePath("/draft")
  return { success: true }
}

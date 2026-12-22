"use server"

import { revalidatePath } from "next/cache"

import { requireAuth } from "@/lib/auth/guards"
import { type Draft, deleteDraft, draftErrorMessage, readDraft } from "@/lib/drafts/store"

export async function deleteDraftAction(kind: Draft["kind"], id: string) {
  const session = await requireAuth()
  const authorId = session.user.id
  try {
    const record = await readDraft(authorId, id)
    if (!record || record.draft.kind !== kind) return { error: "Draft not found" }
    await deleteDraft(record.draft, record.etag)
    revalidatePath("/[locale]/profile", "page")
    return { success: true }
  } catch (error) {
    return { error: draftErrorMessage(error) }
  }
}

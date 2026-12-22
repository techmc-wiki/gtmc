"use server"

import { randomUUID } from "node:crypto"

import { revalidatePath } from "next/cache"

import { requireAuth } from "@/lib/auth/guards"
import {
  draftErrorMessage,
  glossaryOperationsSchema,
  readDraft,
  requireDraftVersion,
  writeDraft,
} from "@/lib/drafts/store"
import { exportGlossaryCsv } from "@/lib/glossary/export"
import { GLOSSARY_CSV_URL } from "@/lib/glossary/source"

export async function createGlossaryDraftAction(): Promise<{ id: string }> {
  const session = await requireAuth()
  const id = randomUUID()
  const now = new Date().toISOString()
  await writeDraft({
    id,
    authorId: session.user.id,
    kind: "glossary",
    title: "",
    updatedAt: now,
    operations: [],
  })
  revalidatePath("/[locale]/profile", "page")
  return { id }
}

export async function updateGlossaryDraftAction(
  id: string,
  operations: unknown[],
  title: string,
  etag: string,
) {
  try {
    const session = await requireAuth()
    const validated = glossaryOperationsSchema.safeParse(operations)
    if (!validated.success) {
      return {
        success: false,
        errors: { operations: validated.error.issues.map((i) => i.message) },
      }
    }
    const record = await readDraft(session.user.id, id)
    if (!record || record.draft.kind !== "glossary") {
      throw new Error("Draft not found")
    }
    requireDraftVersion(record.etag, etag)
    const nextEtag = await writeDraft(
      {
        ...record.draft,
        operations: validated.data,
        title: title.trim(),
        updatedAt: new Date().toISOString(),
      },
      record.etag,
    )
    revalidatePath("/[locale]/profile", "page")
    return { success: true, etag: nextEtag }
  } catch (error) {
    return { success: false, errors: { general: draftErrorMessage(error) } }
  }
}

export async function prepareGlossaryCsvAction(operations: unknown[]) {
  await requireAuth()
  const validated = glossaryOperationsSchema.parse(operations)
  // A unique URL bypasses GitHub's raw-file CDN cache as well as the Next.js cache.
  const response = await fetch(`${GLOSSARY_CSV_URL}?t=${Date.now()}`, {
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  })
  if (!response.ok) throw new Error(`Could not read the glossary: ${response.status}`)
  // Response.text() strips the UTF-8 BOM, which the upstream spreadsheet uses.
  const source = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(
    await response.arrayBuffer(),
  )
  return exportGlossaryCsv(source, validated)
}

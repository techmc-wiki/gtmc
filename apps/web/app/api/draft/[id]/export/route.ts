import { auth } from "@/lib/auth"
import { assertPrivateBlobIdentifier } from "@/lib/blob-stores"
import { exportArticleDraft } from "@/lib/drafts/export"
import { readDraft } from "@/lib/drafts/store"

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  const authorId = session?.user?.id
  if (!authorId) return Response.json({ error: "Unauthorized" }, { status: 401, headers })

  const { id } = await params
  try {
    assertPrivateBlobIdentifier(id)
  } catch {
    return Response.json({ error: "Invalid draft ID" }, { status: 400, headers })
  }

  try {
    const record = await readDraft(authorId, id)
    if (!record || record.draft.kind !== "article") {
      return Response.json({ error: "Draft not found" }, { status: 404, headers })
    }
    const zip = await exportArticleDraft(record.draft, new URL(request.url).origin)
    return new Response(zip, {
      headers: {
        ...headers,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="draft-${id}.zip"`,
      },
    })
  } catch (error) {
    console.error("Draft export failed:", error)
    return Response.json(
      { error: "Could not export all draft files and images. Your saved draft has not changed." },
      { status: 500, headers },
    )
  }
}

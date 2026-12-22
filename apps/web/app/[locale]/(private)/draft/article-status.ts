import { getArticlePullRequest } from "@/lib/articles/pr"
import { deriveDisplayStatus } from "@/lib/drafts/lifecycle"
import type { ArticleDraft } from "@/lib/drafts/store"

export async function getArticleDraftStatus({ status, githubPrNum }: ArticleDraft) {
  if (status !== "SUBMITTED" || !githubPrNum) return status

  try {
    return deriveDisplayStatus(status, await getArticlePullRequest(githubPrNum))
  } catch (error) {
    console.error(`Failed to fetch PR #${githubPrNum}:`, error)
    return status
  }
}

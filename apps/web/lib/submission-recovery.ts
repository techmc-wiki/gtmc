import { assertDraftStatus } from "@/lib/drafts/lifecycle"
import { readDraft, writeDraft } from "@/lib/drafts/store"
import { releaseFailedSubmission } from "@/lib/drafts/submission"
import { type GlossaryPrResult, findGlossaryPullRequestByBranch } from "@/lib/glossary/pr"

/** Pull request facts recovered from a submission attempt. */
interface RecoveredSubmission {
  prNumber: number
  prUrl: string
}

/** An interrupted glossary attempt that may have opened a PR. */
interface GlossarySubmissionRecovery {
  authorId: string
  draftId: string
  token: string
  /** A PR this attempt already opened; skips the lookup when present. */
  result?: GlossaryPrResult
}

function pullRequestFacts(
  pullRequest: { number: number; html_url: string } | null,
): RecoveredSubmission | null {
  return pullRequest ? { prNumber: pullRequest.number, prUrl: pullRequest.html_url } : null
}

/**
 * Resolves a PENDING submission attempt: finalizes the draft when the attempt
 * opened a PR, otherwise releases the lock so the author can retry.
 *
 * Returns the recovered pull request, or `null` when the draft is not PENDING
 * or no PR exists.
 */
export async function reconcileSubmission(
  recovery: GlossarySubmissionRecovery,
): Promise<RecoveredSubmission | null> {
  const record = await readDraft(recovery.authorId, recovery.draftId)
  const draft = record?.draft
  if (!record || draft?.kind !== "glossary" || draft.status !== "PENDING" || !draft.branchName) {
    return null
  }
  const submitted =
    recovery.result ??
    pullRequestFacts(await findGlossaryPullRequestByBranch(draft.branchName, recovery.token))

  if (!submitted) {
    await releaseFailedSubmission(draft, record.etag)
    return null
  }

  const now = new Date().toISOString()
  await writeDraft(
    {
      ...draft,
      status: assertDraftStatus(draft.status, {
        type: "SUBMISSION_SUCCEEDED",
      }),
      githubPrNum: submitted.prNumber,
      githubPrUrl: submitted.prUrl,
      submittedAt: now,
      updatedAt: now,
    },
    record.etag,
  )
  return submitted
}

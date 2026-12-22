/**
 * Private Vercel Blob storage shared by drafts and profiles.
 *
 * Blob connections authenticate through Vercel OIDC: the SDK reads
 * `VERCEL_OIDC_TOKEN`, which Vercel issues and rotates automatically, and pairs
 * it with the store id. Only the store id lives in the environment, so no
 * long-lived read-write token is needed.
 *
 * Drafts and profiles share the private store and follow the same identifier
 * rules, but they are independent layouts: `drafts/<authorId>/<id>.json` and
 * `profiles/<userId>/profile.json`. Each keyspace builds its own keys; only the
 * store lookup and the identifier check are shared here.
 */

export function privateBlobOptions() {
  const storeId = process.env.DRAFT_BLOB_STORE_ID
  if (!storeId) {
    throw new Error("Private draft storage is not configured (DRAFT_BLOB_STORE_ID)")
  }
  return { storeId }
}

export function assertPrivateBlobIdentifier(...segments: string[]) {
  for (const segment of segments) {
    if (!/^[a-zA-Z0-9_-]+$/.test(segment)) {
      throw new Error("Invalid draft identifier")
    }
  }
}

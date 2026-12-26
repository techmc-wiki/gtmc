// eslint-disable-next-line import/no-unassigned-import -- Keep GitHub credentials out of browser bundles.
import "server-only"

type PublicApiPath = `repos/${string}` | `search/issues?${string}`

/**
 * Sends one uncached GET to the GitHub API. Only this fixed host receives the credential, so
 * redirects fail. Callers check the status and must not return an error body to the visitor.
 */
export function fetchPublicGithub(path: PublicApiPath, timeoutMs: number): Promise<Response> {
  const token = process.env.GITHUB_PUBLIC_REPO_PAT
  return fetch(`https://api.github.com/${path}`, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: "application/vnd.github+json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  })
}

/** Matches network failures, refused redirects, timeouts and malformed JSON. */
export function isGithubReadError(error: unknown): boolean {
  return error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException
}

const EXPLICIT_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/

/** Root-relative URL prefix the build mirrors schematic files into. */
export const SCHEMATIC_ASSET_ROUTE = "/schematics"

export interface SchematicAsset {
  /** Repository-relative path inside `content/articles`. */
  repoPath: string
  /** Static URL under `SCHEMATIC_ASSET_ROUTE`, one encoded segment per path part. */
  url: string
}

/**
 * Normalize an article's `::litematica{url=...}` value into a repository path.
 *
 * The viewer reads the Articles repository layout, so the attribute is a path
 * relative to its root (a leading `articles/` is tolerated). External URLs and
 * traversal are rejected: the build mirrors a fixed snapshot, not a proxy.
 */
export function normalizeSchematicRepoPath(input: string): string | null {
  let value = input.replaceAll(/\r?\n/g, "").trim()
  if (!value) return null
  if (EXPLICIT_SCHEME_RE.test(value) || value.startsWith("//")) return null

  try {
    value = decodeURIComponent(value)
  } catch {
    // Keep the raw value; a literal '%' is a valid filename character.
  }

  const segments: string[] = []
  for (const segment of value.replaceAll("\\", "/").split("/")) {
    if (!segment || segment === ".") continue
    if (segment === "..") return null
    segments.push(segment)
  }

  if (segments[0] === "articles") segments.shift()

  return segments.length > 0 ? segments.join("/") : null
}

export function resolveSchematicAsset(input: string): SchematicAsset | null {
  const repoPath = normalizeSchematicRepoPath(input)
  if (!repoPath) return null

  const encodedPath = repoPath.split("/").map(encodeURIComponent).join("/")
  return { repoPath, url: `${SCHEMATIC_ASSET_ROUTE}/${encodedPath}` }
}

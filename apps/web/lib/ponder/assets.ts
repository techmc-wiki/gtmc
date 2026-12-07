import { normalizeSchematicRepoPath } from "@/lib/schematic/assets"

/** Scene module filenames the build compiles. Kept local so this module stays browser-safe. */
const PONDER_SCENE_FILE_RE = /\.ponder\.(ts|js)$/

/** Root-relative URL prefix the build mirrors compiled scene modules into. */
export const PONDER_ASSET_ROUTE = "/ponder"
/** Root-relative URL prefix the build writes baked render resources into. */
export const PONDER_RESOURCES_ROUTE = "/ponder-assets"

export interface PonderModuleAsset {
  /** Repository-relative path inside `content/articles`, still ending `.ts`/`.js`. */
  repoPath: string
  /** Static URL of the compiled module (`/ponder/.../x.ponder.js`). */
  url: string
}

/**
 * Normalize an article's `::ponder{src=...}` value into a scene module path.
 *
 * The build mirrors compiled modules under `PONDER_ASSET_ROUTE`, so external
 * URLs, traversal and non-scene extensions are rejected.
 */
export function resolvePonderModule(input: string): PonderModuleAsset | null {
  const repoPath = normalizeSchematicRepoPath(input)
  if (!repoPath || !PONDER_SCENE_FILE_RE.test(repoPath)) return null

  const compiledPath = repoPath.replace(/\.ts$/, ".js")
  const encodedPath = compiledPath.split("/").map(encodeURIComponent).join("/")
  return { repoPath, url: `${PONDER_ASSET_ROUTE}/${encodedPath}` }
}

import type { Sha } from "@gtmc/microtiming/wire"

import type { MicrotimingIndex } from "./microtiming-index"

/** Locale-less prefix of the standalone viewer routes; `Link` adds the locale. */
export const MICROTIMING_ROUTE = "/microtiming"

const SCHEMATIC_EXTENSION = ".litematic"

/** One compiled publication, addressable at `${MICROTIMING_ROUTE}/${segments.join("/")}`. */
export interface PublishedMicrotiming {
  /** `data/microtiming-index.json` key: the schematic's path inside the articles repository. */
  repoPath: string
  /** Percent-encoded route segments below `MICROTIMING_ROUTE`. */
  segments: string[]
  /** Locale-less href, for `Link` from `@/i18n/navigation`. */
  href: string
  /** Human title, derived from the schematic filename. */
  title: string
  manifest: Sha
}

/** `door.litematic` in `chapters/2/pistons/` reads as `Door`. */
function titleOf(name: string): string {
  const spaced = name.replaceAll(/[-_]+/g, " ").trim()
  const base = spaced || name
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Decoded path segments of a schematic: the index key minus its extension. */
export function publicationSegments(repoPath: string): string[] {
  const withoutExtension = repoPath.toLowerCase().endsWith(SCHEMATIC_EXTENSION)
    ? repoPath.slice(0, -SCHEMATIC_EXTENSION.length)
    : repoPath
  return withoutExtension.split("/").filter((segment) => segment.length > 0)
}

export function publicationHref(repoPath: string): string {
  return `${MICROTIMING_ROUTE}/${publicationSegments(repoPath).map(encodeURIComponent).join("/")}`
}

/**
 * Every publication the browser can open, titled for a list. Failed compiles stay out: their
 * articles fall back to the static schematic viewer, and a page that can never render should not
 * be linked or indexed.
 */
export function publishedMicrotimings(index: MicrotimingIndex): PublishedMicrotiming[] {
  const entries: Array<{ repoPath: string; name: string; parent: string; manifest: Sha }> = []
  for (const [repoPath, entry] of Object.entries(index)) {
    if (!("manifest" in entry)) continue
    const segments = publicationSegments(repoPath)
    entries.push({
      repoPath,
      name: titleOf(segments.at(-1) ?? repoPath),
      parent: segments.length > 1 ? titleOf(segments.at(-2) ?? "") : "",
      manifest: entry.manifest,
    })
  }

  // Two schematics share a filename across chapters; the parent folder tells them apart.
  const occurrences = new Map<string, number>()
  for (const entry of entries) occurrences.set(entry.name, (occurrences.get(entry.name) ?? 0) + 1)

  return entries
    .map(({ repoPath, name, parent, manifest }) => ({
      repoPath,
      segments: publicationSegments(repoPath),
      href: publicationHref(repoPath),
      title: (occurrences.get(name) ?? 0) > 1 && parent ? `${name} · ${parent}` : name,
      manifest,
    }))
    .toSorted((a, b) => a.title.localeCompare(b.title) || a.repoPath.localeCompare(b.repoPath))
}

/** Resolves decoded route segments to a publication; `null` means the route has nothing to show. */
export function findMicrotiming(
  index: MicrotimingIndex,
  segments: readonly string[],
): PublishedMicrotiming | null {
  const parts: string[] = []
  for (const segment of segments) {
    if (!segment || segment === "." || segment === ".." || /[\\/]/.test(segment)) return null
    parts.push(segment)
  }
  if (parts.length === 0) return null

  const path = parts.join("/")
  const repoPath = [path, `${path}${SCHEMATIC_EXTENSION}`].find((candidate) => {
    const entry = index[candidate]
    return entry !== undefined && "manifest" in entry
  })
  if (repoPath === undefined) return null

  return (
    publishedMicrotimings(index).find((microtiming) => microtiming.repoPath === repoPath) ?? null
  )
}

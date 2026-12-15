import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { loadArticleIdentityConfig } from "./articles/config"
import { peopleDataPath } from "./articles/layout"
import {
  canonicalizeHandleFromData,
  resolveProfileHandleFromData,
  type ArticlePeopleData,
  type PeopleEntry,
} from "./articles/people"
import type { ArticleManifest } from "./articles/types"

export interface ArticlePeopleOptions {
  configDir: string
  dataDir: string
  manifest: ArticleManifest
}

export interface ArticleIdentityConfig {
  people: Record<string, PeopleEntry>
  aliases: Map<string, string>
  maintainers: string[]
  exclusions: string[]
}

function sortStrings(values: Iterable<string>): string[] {
  return [...values].toSorted((a, b) => a.localeCompare(b))
}

function sortedRecord<T>(entries: Iterable<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].toSorted(([a], [b]) => a.localeCompare(b)))
}

/** Resolves raw identity configuration against the manifest into lookup-ready people data. */
export function buildArticlePeopleData(
  { people, aliases, maintainers, exclusions }: ArticleIdentityConfig,
  manifest: ArticleManifest,
): ArticlePeopleData {
  // Aliases win; a people key without an alias canonicalizes to itself.
  const canonicalHandles = new Map<string, string>()
  for (const [identifier, canonical] of aliases) {
    canonicalHandles.set(identifier.toLowerCase(), canonical)
  }
  const peopleKeys = Object.keys(people).map((rawKey) => rawKey.trim())
  for (const peopleKey of peopleKeys) {
    if (!canonicalHandles.has(peopleKey.toLowerCase())) {
      canonicalHandles.set(peopleKey.toLowerCase(), peopleKey)
    }
  }

  const peopleKeyByCanonical = new Map<string, string>()
  for (const peopleKey of peopleKeys) {
    const canonical = canonicalHandles.get(peopleKey.toLowerCase()) ?? peopleKey
    peopleKeyByCanonical.set(canonical.toLowerCase(), peopleKey)
  }

  // Each identity is listed under both its raw and alias-resolved form.
  const expandIdentities = (identities: string[]): Set<string> => {
    const expanded = new Set<string>()
    for (const identity of identities) {
      const lower = identity.toLowerCase()
      expanded.add(lower)
      const resolved = canonicalHandles.get(lower)
      if (resolved) expanded.add(resolved.toLowerCase())
    }
    return expanded
  }

  const data: ArticlePeopleData = {
    version: 1,
    people: {},
    canonicalHandles: sortedRecord(canonicalHandles),
    peopleKeyByCanonical: sortedRecord(peopleKeyByCanonical),
    maintainerIdentities: sortStrings(expandIdentities(maintainers)),
    maintainerHandles: [],
    excludedAuthors: sortStrings(expandIdentities(exclusions)),
  }

  const maintainerHandles = new Map<string, string>()
  for (const maintainer of data.maintainerIdentities) {
    const canonical = canonicalizeHandleFromData(data, maintainer)
    const key = canonical.toLowerCase()
    if (key !== "gtmc-bot" && peopleKeyByCanonical.has(key)) {
      maintainerHandles.set(key, canonical)
    }
  }
  data.maintainerHandles = sortStrings(maintainerHandles.values())

  data.people = sortedRecord(
    Object.entries(people).map(([rawKey, entry]) => {
      const key = rawKey.trim()
      return [
        key,
        {
          key,
          name: entry.name,
          description: entry.description ?? null,
          ...(entry.descriptions === undefined ? {} : { descriptions: entry.descriptions }),
          profile: entry.profile ?? null,
          email: entry.email ?? null,
          social: entry.social ?? {},
          isFallback: false,
          profileHandle: resolveProfileHandleFromData(data, key, manifest),
        },
      ]
    }),
  )

  return data
}

export async function generateArticlePeople({
  configDir,
  dataDir,
  manifest,
}: ArticlePeopleOptions): Promise<void> {
  const data = buildArticlePeopleData(await loadArticleIdentityConfig(configDir), manifest)

  const outputPath = peopleDataPath(dataDir)
  await mkdir(path.dirname(outputPath), { recursive: true })
  await writeFile(outputPath, JSON.stringify(data, null, 2) + "\n", "utf-8")
}

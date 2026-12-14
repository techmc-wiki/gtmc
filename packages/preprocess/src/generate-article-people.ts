import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { loadArticleIdentityConfig } from "./articles/config"
import { peopleDataPath } from "./articles/layout"
import type {
  ArticlePeopleData,
  GeneratedPerson,
  PeopleEntry,
  ResolvedPerson,
} from "./articles/people"
import type { ArticleManifest } from "./articles/types"

export interface ArticlePeopleOptions {
  configDir: string
  dataDir: string
  manifest: ArticleManifest
}

function sortStrings(values: Iterable<string>): string[] {
  return [...values].toSorted((a, b) => a.localeCompare(b))
}

function sortedRecord<T>(entries: Iterable<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].toSorted(([a], [b]) => a.localeCompare(b)))
}

function buildGeneratedPerson(
  peopleKey: string,
  entry: PeopleEntry,
  profileHandle: string | null,
): GeneratedPerson {
  const person: ResolvedPerson = {
    key: peopleKey,
    name: entry.name,
    description: entry.description ?? null,
    profile: entry.profile ?? null,
    email: entry.email ?? null,
    social: entry.social ?? {},
    isFallback: false,
  }
  if (entry.descriptions !== undefined) {
    person.descriptions = entry.descriptions
  }

  return { ...person, profileHandle }
}

export async function generateArticlePeople({
  configDir,
  dataDir,
  manifest,
}: ArticlePeopleOptions): Promise<void> {
  const {
    people: rawPeople,
    aliases,
    maintainers,
    exclusions,
  } = await loadArticleIdentityConfig(configDir)

  const forwardAliases = new Map<string, string>()
  for (const [identifier, canonical] of aliases) {
    forwardAliases.set(identifier.toLowerCase(), canonical)
  }

  const people = new Map<string, PeopleEntry>()
  for (const [rawKey, entry] of Object.entries(rawPeople)) {
    people.set(rawKey.trim(), entry)
  }

  const peopleKeyToCanonical = new Map<string, string>()
  for (const peopleKey of people.keys()) {
    peopleKeyToCanonical.set(peopleKey, forwardAliases.get(peopleKey.toLowerCase()) ?? peopleKey)
  }

  const peopleKeysLower = new Map<string, string>()
  for (const peopleKey of people.keys()) {
    peopleKeysLower.set(peopleKey.toLowerCase(), peopleKey)
  }

  const peopleKeyByCanonical = new Map<string, string>()
  for (const [peopleKey, canonical] of peopleKeyToCanonical) {
    peopleKeyByCanonical.set(canonical.toLowerCase(), peopleKey)
  }

  const canonicalizeHandle = (handle: string): string => {
    const normalized = handle.trim()
    const fromForward = forwardAliases.get(normalized.toLowerCase())
    if (fromForward) return fromForward

    const peopleKey = peopleKeysLower.get(normalized.toLowerCase())
    if (peopleKey) {
      const canonical = peopleKeyToCanonical.get(peopleKey)
      if (canonical) return canonical
    }

    return normalized
  }

  const maintainerSet = new Set<string>()
  for (const maintainer of maintainers) {
    const lower = maintainer.toLowerCase()
    maintainerSet.add(lower)
    const resolved = forwardAliases.get(lower)
    if (resolved) maintainerSet.add(resolved.toLowerCase())
  }

  const excludedSet = new Set<string>()
  for (const identity of exclusions) {
    const lower = identity.toLowerCase()
    excludedSet.add(lower)
    const resolved = forwardAliases.get(lower)
    if (resolved) excludedSet.add(resolved.toLowerCase())
  }

  const maintainerHandles = new Map<string, string>()
  for (const maintainer of maintainerSet) {
    const canonical = canonicalizeHandle(maintainer)
    const key = canonical.toLowerCase()
    if (key !== "gtmc-bot" && peopleKeyByCanonical.has(key)) {
      maintainerHandles.set(key, canonical)
    }
  }

  const uniqueAuthors = new Set<string>()
  for (const entry of Object.values(manifest)) {
    if (entry.isFolder) continue

    if (entry.author) {
      const canonical = canonicalizeHandle(entry.author)
      if (!excludedSet.has(canonical.toLowerCase())) {
        uniqueAuthors.add(canonical)
      }
    }

    if (entry.coAuthors) {
      for (const coAuthor of entry.coAuthors) {
        if (coAuthor) {
          const canonical = canonicalizeHandle(coAuthor)
          if (!excludedSet.has(canonical.toLowerCase())) {
            uniqueAuthors.add(canonical)
          }
        }
      }
    }
  }

  const profileHandleMap = new Map<string, string>()
  for (const handle of [
    ...sortStrings(uniqueAuthors),
    ...sortStrings(maintainerHandles.values()),
  ]) {
    profileHandleMap.set(handle.toLowerCase(), handle)
  }
  const profileHandles = sortStrings(profileHandleMap.values())

  const generatedPeople: Array<[string, GeneratedPerson]> = []
  for (const [peopleKey, entry] of people) {
    const canonical = peopleKeyToCanonical.get(peopleKey)
    let profileHandle: string | null = null
    if (canonical) {
      const resolvedCanonical = canonicalizeHandle(canonical)
      profileHandle =
        profileHandles.find((handle) => handle.toLowerCase() === resolvedCanonical.toLowerCase()) ??
        null
    }
    generatedPeople.push([peopleKey, buildGeneratedPerson(peopleKey, entry, profileHandle)])
  }

  const data: ArticlePeopleData = {
    version: 1,
    people: sortedRecord(generatedPeople),
    canonicalHandles: sortedRecord(forwardAliases),
    peopleKeyByCanonical: sortedRecord(peopleKeyByCanonical),
    maintainerIdentities: sortStrings(maintainerSet),
    maintainerHandles: sortStrings(maintainerHandles.values()),
    excludedAuthors: sortStrings(excludedSet),
  }

  const outputPath = peopleDataPath(dataDir)
  await mkdir(path.dirname(outputPath), { recursive: true })
  await writeFile(outputPath, JSON.stringify(data, null, 2) + "\n", "utf-8")
}

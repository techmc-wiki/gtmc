import type { ArticleLocale, ArticleManifest } from "./types"

export type PersonSocial = {
  github?: string
  bilibili?: string
  twitter?: string
  website?: string
  custom?: Array<{ label: string; url: string }>
}

export type PeopleEntry = {
  name: string
  description?: string
  descriptions?: Partial<Record<ArticleLocale, string>>
  profile?: string
  email?: string
  social?: PersonSocial
}

export type ResolvedPerson = {
  key: string
  name: string
  description: string | null
  descriptions?: Partial<Record<ArticleLocale, string>>
  profile: string | null
  email: string | null
  social: PersonSocial
  isFallback: boolean
}

export type GeneratedPerson = ResolvedPerson & {
  profileHandle: string | null
}

export type ArticlePeopleData = {
  version: 1
  people: Record<string, GeneratedPerson>
  /** Lowercased alias, canonical handle, or people key to its canonical handle. */
  canonicalHandles: Record<string, string>
  peopleKeyByCanonical: Record<string, string>
  maintainerIdentities: string[]
  maintainerHandles: string[]
  excludedAuthors: string[]
}

const SERVICE_ACCOUNT_HANDLE = "gtmc-bot"

function canonicalizeHandleFromData(data: ArticlePeopleData, handle: string): string {
  const normalized = handle.trim()
  return data.canonicalHandles[normalized.toLowerCase()] ?? normalized
}

function isSameAuthorFromData(data: ArticlePeopleData, first: string, second: string): boolean {
  return (
    canonicalizeHandleFromData(data, first).toLowerCase() ===
    canonicalizeHandleFromData(data, second).toLowerCase()
  )
}

function isAttributionExcludedFromData(data: ArticlePeopleData, handle: string): boolean {
  return data.excludedAuthors.includes(canonicalizeHandleFromData(data, handle).toLowerCase())
}

function isMaintainerFromData(data: ArticlePeopleData, handle: string): boolean {
  const canonical = canonicalizeHandleFromData(data, handle).toLowerCase()
  return canonical !== SERVICE_ACCOUNT_HANDLE && data.maintainerIdentities.includes(canonical)
}

/** Sorted canonical handles from non-folder article attribution, omitting exclusions. */
function getUniqueAuthorsFromData(data: ArticlePeopleData, manifest: ArticleManifest): string[] {
  const authors = new Set<string>()

  for (const entry of Object.values(manifest)) {
    if (entry.isFolder) continue

    for (const handle of [entry.author, ...(entry.coAuthors ?? [])]) {
      if (!handle) continue
      const canonical = canonicalizeHandleFromData(data, handle)
      if (!data.excludedAuthors.includes(canonical.toLowerCase())) {
        authors.add(canonical)
      }
    }
  }

  return [...authors].toSorted((a, b) => a.localeCompare(b))
}

/** Union of public article-author and maintainer handles; the role sets stay independent. */
function getProfileHandlesFromData(data: ArticlePeopleData, manifest: ArticleManifest): string[] {
  const handles = new Map<string, string>()

  for (const handle of [...getUniqueAuthorsFromData(data, manifest), ...data.maintainerHandles]) {
    handles.set(handle.toLowerCase(), handle)
  }

  return [...handles.values()].toSorted((a, b) => a.localeCompare(b))
}

/** Resolves a handle or alias to its canonical public profile handle. */
function resolveProfileHandleFromData(
  data: ArticlePeopleData,
  handle: string,
  manifest: ArticleManifest,
): string | null {
  const canonical = canonicalizeHandleFromData(data, handle).toLowerCase()
  return (
    getProfileHandlesFromData(data, manifest).find(
      (profileHandle) => profileHandle.toLowerCase() === canonical,
    ) ?? null
  )
}

function resolvePersonFromData(data: ArticlePeopleData, key: string): ResolvedPerson {
  const normalized = key.trim()
  const entry = data.people[normalized]

  if (entry) {
    const person: ResolvedPerson = {
      key: normalized,
      name: entry.name,
      description: entry.description,
      profile: entry.profile,
      email: entry.email,
      social: entry.social,
      isFallback: false,
    }
    if (entry.descriptions !== undefined) {
      person.descriptions = entry.descriptions
    }
    return person
  }

  return {
    key: normalized,
    name: normalized,
    description: null,
    profile: null,
    email: null,
    social: {},
    isFallback: true,
  }
}

function resolveAuthorPersonFromData(data: ArticlePeopleData, handle: string): ResolvedPerson {
  const canonical = canonicalizeHandleFromData(data, handle)
  const peopleKey = data.peopleKeyByCanonical[canonical.toLowerCase()]

  return resolvePersonFromData(data, peopleKey ?? canonical)
}

function getPersonDescriptionFromData(
  data: ArticlePeopleData,
  person: ResolvedPerson,
  locale: ArticleLocale,
): string | null {
  const entry = data.people[person.key]
  const localized = (entry?.descriptions?.[locale] ?? person.descriptions?.[locale])?.trim()
  if (localized) return localized

  const legacyDescription = (entry?.description ?? person.description)?.trim()
  if (!legacyDescription || legacyDescription === "（这里是简介）") return null

  const containsCjk = /[\u3400-\u9fff\uf900-\ufaff]/u.test(legacyDescription)
  if ((locale === "zh") === containsCjk) return legacyDescription

  return null
}

export {
  canonicalizeHandleFromData,
  getPersonDescriptionFromData,
  getProfileHandlesFromData,
  getUniqueAuthorsFromData,
  isAttributionExcludedFromData,
  isMaintainerFromData,
  isSameAuthorFromData,
  resolveAuthorPersonFromData,
  resolvePersonFromData,
  resolveProfileHandleFromData,
}

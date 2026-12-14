import type { ArticleLocale } from "./types"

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
  canonicalHandles: Record<string, string>
  peopleKeyByCanonical: Record<string, string>
  maintainerIdentities: string[]
  maintainerHandles: string[]
  excludedAuthors: string[]
}

function normalizePeopleKey(raw: string): string {
  return raw.trim()
}

function canonicalizeHandleFromData(data: ArticlePeopleData, handle: string): string {
  const normalized = handle.trim()
  const fromForward = data.canonicalHandles[normalized.toLowerCase()]
  if (fromForward) return fromForward

  const normalizedLower = normalized.toLowerCase()
  for (const peopleKey of Object.keys(data.people)) {
    if (peopleKey.toLowerCase() !== normalizedLower) continue
    const canonical = data.canonicalHandles[peopleKey.toLowerCase()] ?? peopleKey
    if (canonical) return canonical
  }

  return normalized
}

function resolvePersonFromData(data: ArticlePeopleData, key: string): ResolvedPerson {
  const normalized = normalizePeopleKey(key)
  const entry = data.people[normalized]

  if (entry) {
    const person: ResolvedPerson = {
      key: normalized,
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

  if (peopleKey) {
    return resolvePersonFromData(data, peopleKey)
  }

  return resolvePersonFromData(data, canonical)
}

function getPersonDescriptionFromData(
  data: ArticlePeopleData,
  person: ResolvedPerson,
  locale: ArticleLocale,
): string | null {
  const entry = data.people[person.key] ?? data.people[normalizePeopleKey(person.key)]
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
  resolvePersonFromData,
  resolveAuthorPersonFromData,
  getPersonDescriptionFromData,
}

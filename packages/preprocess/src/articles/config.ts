import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { load as yamlLoad } from "js-yaml"

import type { PeopleEntry } from "./people"

export const ARTICLE_CONFIG_FILE_NAMES = {
  people: "people.yml",
  maintainers: "maintainers.yml",
  articleEditExclusions: "article-edit-exclusions.yml",
  authorAliases: "authors-alias.yml",
  authorAliasOverrides: "author-alias-overrides.yml",
} as const

type AliasYaml = Record<string, string[]>

const cache = new Map<string, unknown>()

/**
 * Returns configured Git usernames in lowercase without resolving aliases.
 * Attribution filters expand these identities to canonical handles when needed.
 */
export async function loadArticleEditExclusions(configDir: string): Promise<string[]> {
  const key = `exclusions:${configDir}`
  const cached = cache.get(key) as string[] | undefined
  if (cached) return cached

  try {
    const content = await readFile(
      join(configDir, ARTICLE_CONFIG_FILE_NAMES.articleEditExclusions),
      "utf-8",
    )
    const exclusions = ((yamlLoad(content) as string[]) || []).map((id) => id.toLowerCase())
    cache.set(key, exclusions)
    return exclusions
  } catch {
    cache.set(key, [])
    return []
  }
}

/**
 * Maps every canonical handle and alias to its canonical username. The
 * generated alias file is merged first, then optional overrides take precedence.
 */
export async function loadAuthorAliases(configDir: string): Promise<Map<string, string>> {
  const key = `aliases:${configDir}`
  const cached = cache.get(key) as Map<string, string> | undefined
  if (cached) return cached

  const aliasMap = new Map<string, string>()
  const merge = (entries: AliasYaml | null | undefined) => {
    if (!entries) return
    for (const [canonical, aliasList] of Object.entries(entries)) {
      aliasMap.set(canonical, canonical)
      for (const alias of aliasList) aliasMap.set(alias, canonical)
    }
  }

  try {
    const content = await readFile(
      join(configDir, ARTICLE_CONFIG_FILE_NAMES.authorAliases),
      "utf-8",
    )
    merge(yamlLoad(content) as AliasYaml | null)
  } catch {}

  try {
    const content = await readFile(
      join(configDir, ARTICLE_CONFIG_FILE_NAMES.authorAliasOverrides),
      "utf-8",
    )
    merge(yamlLoad(content) as AliasYaml | null)
  } catch {}

  cache.set(key, aliasMap)
  return aliasMap
}

export async function loadMaintainers(configDir: string): Promise<string[]> {
  const key = `maintainers:${configDir}`
  const cached = cache.get(key) as string[] | undefined
  if (cached) return cached

  try {
    const content = await readFile(join(configDir, ARTICLE_CONFIG_FILE_NAMES.maintainers), "utf-8")
    const parsed = yamlLoad(content)
    const maintainers = Array.isArray(parsed) ? (parsed as string[]) : []
    cache.set(key, maintainers)
    return maintainers
  } catch {
    cache.set(key, [])
    return []
  }
}

export async function loadPeopleEntries(configDir: string): Promise<Record<string, PeopleEntry>> {
  const key = `people:${configDir}`
  const cached = cache.get(key) as Record<string, PeopleEntry> | undefined
  if (cached) return cached

  const raw = await readFile(join(configDir, ARTICLE_CONFIG_FILE_NAMES.people), "utf8")
  const parsed = yamlLoad(raw)
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      `${ARTICLE_CONFIG_FILE_NAMES.people} must parse to a YAML mapping of people entries`,
    )
  }
  const people = parsed as Record<string, PeopleEntry>
  cache.set(key, people)
  return people
}

export async function loadArticleIdentityConfig(configDir: string): Promise<{
  people: Record<string, PeopleEntry>
  aliases: Map<string, string>
  maintainers: string[]
  exclusions: string[]
}> {
  const [people, aliases, maintainers, exclusions] = await Promise.all([
    loadPeopleEntries(configDir),
    loadAuthorAliases(configDir),
    loadMaintainers(configDir),
    loadArticleEditExclusions(configDir),
  ])

  return { people, aliases, maintainers, exclusions }
}

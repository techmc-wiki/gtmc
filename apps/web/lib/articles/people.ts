import {
  getPersonDescriptionFromData,
  resolvePersonFromData,
  type GeneratedPerson,
  type ResolvedPerson,
} from "@gtmc/preprocess/articles/people"
import type { ArticleLocale } from "@gtmc/preprocess/articles/types"

import { ARTICLE_PEOPLE_DATA } from "@/lib/articles/people-data"

export type { GeneratedPerson, ResolvedPerson }

export function getPersonDescription(person: ResolvedPerson, locale: ArticleLocale): string | null {
  return getPersonDescriptionFromData(ARTICLE_PEOPLE_DATA, person, locale)
}

export function resolveMentionPerson(key: string): GeneratedPerson {
  const normalized = key.trim()
  const entry = ARTICLE_PEOPLE_DATA.people[normalized]
  if (entry) {
    return entry
  }

  return {
    ...resolvePersonFromData(ARTICLE_PEOPLE_DATA, normalized),
    profileHandle: null,
  }
}

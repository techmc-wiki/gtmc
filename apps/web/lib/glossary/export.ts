import type { z } from "zod"

import {
  GLOSSARY_COLUMNS,
  type GlossaryRow,
  parseGlossaryCsv,
  serializeGlossaryCsv,
} from "@/lib/glossary/csv"
import type { glossaryOperationsSchema } from "@/lib/glossary/operations"

const NAME = "Full Form (English)"

export type GlossaryEditOperation = z.infer<typeof glossaryOperationsSchema>[number]

export type GlossaryExport =
  | { status: "ready"; csv: string }
  | { status: "conflict"; term: string }
  | { status: "invalid" | "unchanged" }

function termKey(row: GlossaryRow) {
  return row[NAME].trim().toLowerCase()
}

function sameRow(a: GlossaryRow, b: GlossaryRow) {
  return GLOSSARY_COLUMNS.every((column) => a[column] === b[column])
}

// The manifest trims and dedupes categories, so compare them as a set.
function categoryKey(row: GlossaryRow) {
  const categories = row.Category.split(";").map((category) => category.trim())
  return [...new Set(categories.filter(Boolean))].toSorted().join(";")
}

// Slugs are assigned in manifest order, so a new row with a similar name can change
// them. English names repeat across categories, so a lone row with the same name may
// be a different term: require the original category even without other candidates.
function matchOriginal(candidates: GlossaryRow[], before: GlossaryRow, after?: GlossaryRow) {
  const category = categoryKey(before)
  const matches = candidates.filter(
    (row) => row[NAME] === before[NAME] && categoryKey(row) === category,
  )
  if (matches.length === 1) return matches[0]
  // A category change that is already upstream no longer matches the original.
  if (!matches.length) return after && candidates.find((row) => sameRow(row, after))
  const exact = matches.filter((row) => sameRow(row, before))
  return exact.length === 1 ? exact[0] : undefined
}

export function exportGlossaryCsv(
  source: string,
  operations: readonly GlossaryEditOperation[],
): GlossaryExport {
  const parsed = parseGlossaryCsv(source)
  const byName = new Map<string, GlossaryRow[]>()
  for (const row of parsed.rows) {
    const key = termKey(row)
    const group = byName.get(key)
    if (group) group.push(row)
    else byName.set(key, [row])
  }

  const matched = new Set<GlossaryRow>()
  const replacements = new Map<GlossaryRow, GlossaryRow | null>()
  const insertions: GlossaryRow[] = []
  for (const { kind, before, after } of operations) {
    if (kind !== "delete") {
      if (!after || !termKey(after)) return { status: "invalid" }
      const key = termKey(after)
      if (kind === "add" || (before && key !== termKey(before))) {
        if (byName.has(key)) return { status: "conflict", term: after[NAME] }
        byName.set(key, [])
      }
      if (kind === "add") {
        insertions.push(after)
        continue
      }
    }
    if (!before) return { status: "invalid" }
    if (kind === "edit" && after && sameRow(before, after)) continue

    const current = matchOriginal(byName.get(termKey(before)) ?? [], before, after)
    const term = before[NAME]
    if (!current || matched.has(current)) return { status: "conflict", term }
    matched.add(current)
    if (kind === "delete") {
      if (!sameRow(current, before)) return { status: "conflict", term }
      replacements.set(current, null)
      continue
    }
    if (!after) return { status: "invalid" }

    // Apply only the author's changed cells. The public manifest may omit fields
    // and other contributors may have changed unrelated translations since then.
    let updated: GlossaryRow | undefined
    for (const column of GLOSSARY_COLUMNS) {
      if (before[column] === after[column] || current[column] === after[column]) continue
      if (current[column] !== before[column]) return { status: "conflict", term }
      updated ??= { ...current }
      updated[column] = after[column]
    }
    if (!updated) continue
    if (updated.Category === current.Category) {
      replacements.set(current, updated)
    } else {
      replacements.set(current, null)
      insertions.push(updated)
    }
  }

  if (!replacements.size && !insertions.length) return { status: "unchanged" }
  const rows: GlossaryRow[] = []
  for (const original of parsed.rows) {
    const replacement = replacements.get(original)
    if (replacement !== null) rows.push(replacement ?? original)
  }
  // Keep the source's category order without re-sorting untouched rows.
  for (const row of insertions) {
    const index = rows.findIndex((other) => row.Category.localeCompare(other.Category, "en") < 0)
    rows.splice(index === -1 ? rows.length : index, 0, row)
  }
  return { status: "ready", csv: serializeGlossaryCsv(rows, parsed) }
}

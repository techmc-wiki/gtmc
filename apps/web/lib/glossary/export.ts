import type { GlossaryDraft } from "@/lib/drafts/store"
import {
  GLOSSARY_COLUMNS,
  type GlossaryRow,
  parseGlossaryCsv,
  serializeGlossaryCsv,
} from "@/lib/glossary/csv"

const NAME = "Full Form (English)"

export type GlossaryEditOperation = GlossaryDraft["operations"][number]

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

// Slugs are assigned in manifest order. A new row with a similar name can change
// a slug, so match the original English term and disambiguate using the saved row.
function matchOriginal(candidates: GlossaryRow[], before: GlossaryRow) {
  if (candidates.length === 1) {
    return candidates[0][NAME] === before[NAME] ? candidates[0] : undefined
  }
  const matches = candidates.filter((row) => sameRow(row, before))
  return matches.length === 1 ? matches[0] : undefined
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

    const current = matchOriginal(byName.get(termKey(before)) ?? [], before)
    const term = before[NAME]
    if (!current || replacements.has(current)) return { status: "conflict", term }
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

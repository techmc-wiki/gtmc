import Papa from "papaparse"

/** `"Portugese"` intentionally matches the source CSV header. */
export const GLOSSARY_COLUMNS = [
  "Category",
  "Short Form",
  "Regex",
  "Full Form (English)",
  "Related",
  "Description",
  "Arabic",
  "Description (Arabic)",
  "Chinese",
  "Description (Chinese)",
  "French",
  "Description (French)",
  "German",
  "Description (German)",
  "Italian",
  "Description (Italian)",
  "Japanese",
  "Description (Japanese)",
  "Korean",
  "Description (Korean)",
  "Portugese",
  "Description (Portugese)",
  "Russian",
  "Description (Russian)",
  "Spanish",
  "Description (Spanish)",
] as const

export type GlossaryColumn = (typeof GLOSSARY_COLUMNS)[number]

export type GlossaryRow = Record<GlossaryColumn, string>

interface ParseGlossaryResult {
  rows: GlossaryRow[]
  headerOrder: GlossaryColumn[]
  hadBom: boolean
  lineEnding: "\n" | "\r\n"
  hasFinalNewline: boolean
}

const BOM = "\ufeff"

/** Rejects missing or unexpected columns and captures the source encoding details needed for a byte-preserving rewrite. */
export function parseGlossaryCsv(input: string): ParseGlossaryResult {
  const hadBom = input.startsWith(BOM)
  const content = hadBom ? input.slice(1) : input

  const result = Papa.parse<Record<string, string>>(content, {
    delimiter: ",",
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
  })

  if (result.errors.length > 0) {
    const firstErr = result.errors[0]
    throw new Error(`CSV parse error at row ${firstErr.row ?? "?"}: ${firstErr.message}`)
  }

  const detectedFields = result.meta.fields ?? []
  const headerOrder = detectedFields as GlossaryColumn[]

  const expectedSet = new Set(GLOSSARY_COLUMNS)
  const detectedSet = new Set(detectedFields)

  if (detectedSet.size !== expectedSet.size) {
    throw new Error(
      `Header column count mismatch: expected ${GLOSSARY_COLUMNS.length}, got ${detectedFields.length}`,
    )
  }

  for (const col of detectedFields) {
    if (!expectedSet.has(col as GlossaryColumn)) {
      throw new Error(`Unexpected column in CSV header: "${col}"`)
    }
  }

  for (const col of GLOSSARY_COLUMNS) {
    if (!detectedSet.has(col)) {
      throw new Error(`Missing column in CSV header: "${col}"`)
    }
  }

  const rows = result.data as GlossaryRow[]

  const lineEnding = result.meta.linebreak === "\r\n" ? "\r\n" : "\n"
  return { rows, headerOrder, hadBom, lineEnding, hasFinalNewline: content.endsWith(lineEnding) }
}

/** Minimal quoting preserves the source CSV's diff-friendly style. */
function escapeCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`
  }
  return value
}

/**
 * Papa's serializer would quote leading or trailing whitespace, so edits
 * would create unnecessary CSV diffs. Preserve the parsed header order,
 * line endings, BOM, and minimal quoting instead.
 */
export function serializeGlossaryCsv(rows: GlossaryRow[], opts: Omit<ParseGlossaryResult, "rows">) {
  const { headerOrder, hadBom, lineEnding, hasFinalNewline } = opts
  const lines = [headerOrder.join(",")]
  for (const row of rows) {
    lines.push(headerOrder.map((col) => escapeCell(row[col])).join(","))
  }
  if (hasFinalNewline) lines.push("")
  const csv = lines.join(lineEnding)

  return hadBom ? BOM + csv : csv
}

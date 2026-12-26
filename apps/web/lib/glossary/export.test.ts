import Papa from "papaparse"
import { expect, test } from "vite-plus/test"

import { GLOSSARY_COLUMNS, type GlossaryRow, parseGlossaryCsv } from "@/lib/glossary/csv"
import { exportGlossaryCsv } from "@/lib/glossary/export"
import { emptyGlossaryRow } from "@/lib/glossary/rows"

function term(name: string, fields: Partial<GlossaryRow> = {}): GlossaryRow {
  return { ...emptyGlossaryRow(), "Full Form (English)": name, ...fields }
}

test("exports only changed cells over the latest CSV, preserving its format and other contributors' work", () => {
  const before = term("A+B", { Category: "logic", Description: "Old" })
  const latest = { ...before, Chinese: "加法", "Description (Spanish)": "Suma" }
  const addedUpstream = term("AB", { Category: "logic" })
  const columns = GLOSSARY_COLUMNS.toReversed()
  const source = `\ufeff${Papa.unparse([addedUpstream, latest], { columns, newline: "\r\n" })}\r\n`
  const description = 'Add "A", then\nadd B'
  const result = exportGlossaryCsv(source, [
    { kind: "edit", slug: "ab", before, after: { ...before, Description: description } },
  ])

  expect(result).toEqual({
    status: "ready",
    csv: source.replace("Old", '"Add ""A"", then\nadd B"'),
  })
})

test("deletes the matching duplicate, renames a different row, and places a new term in category order", () => {
  const first = term("Clock", { Category: "coding" })
  const second = term("Clock", { Category: "redstone" })
  const last = term("Sorter", { Category: "storage" })
  const renamed = { ...last, "Full Form (English)": "Item Sorter" }
  const addition = term("Piston", { Category: "mechanics" })
  const source = Papa.unparse([first, second, last], { newline: "\n" })
  const result = exportGlossaryCsv(source, [
    { kind: "delete", slug: "clock-2", before: second },
    { kind: "edit", slug: "sorter", before: last, after: renamed },
    { kind: "add", slug: "new-term", after: addition },
  ])

  expect(result.status).toBe("ready")
  if (result.status !== "ready") return
  expect(result.csv.endsWith("\n")).toBe(false)
  expect(parseGlossaryCsv(result.csv).rows).toEqual([first, addition, renamed])
})

test("blocks the entire export if a change would overwrite or delete a newer value", () => {
  const before = term("Clock", { Chinese: "时钟" })
  const source = Papa.unparse([{ ...before, Chinese: "时钟电路" }])
  const after = { ...before, Chinese: "脉冲发生器" }
  const addition = { kind: "add", slug: "torch", after: term("Torch") } as const
  expect(
    exportGlossaryCsv(source, [addition, { kind: "edit", slug: "clock", before, after }]),
  ).toEqual({
    status: "conflict",
    term: "Clock",
  })
  expect(exportGlossaryCsv(source, [{ kind: "delete", slug: "clock", before }])).toEqual({
    status: "conflict",
    term: "Clock",
  })
})

test("does not guess at missing or ambiguous targets or create duplicate terms", () => {
  const before = term("Observer")
  const after = term("Block Detector")
  const edit = { kind: "edit", slug: "observer", before, after } as const
  expect(exportGlossaryCsv(Papa.unparse([term("Other")]), [edit]).status).toBe("conflict")
  expect(exportGlossaryCsv(Papa.unparse([before, before]), [edit]).status).toBe("conflict")
  expect(exportGlossaryCsv(Papa.unparse([before, after]), [edit]).status).toBe("conflict")
  expect(
    exportGlossaryCsv(Papa.unparse([before]), [
      { kind: "add", slug: "new-term", after: term("observer ") },
    ]).status,
  ).toBe("conflict")
})

test("does not retarget a change when only a same-named term from another category remains", () => {
  const computational = term("Decoder", { Category: "computational" })
  const storage = term("Decoder", { Category: "storage" })
  for (const [before, survivor] of [
    [computational, storage],
    [storage, computational],
  ]) {
    const source = Papa.unparse([survivor])
    const conflict = { status: "conflict", term: "Decoder" }
    // Each changed cell has the same value in both rows, so cell checks cannot catch this.
    for (const change of [{ Chinese: "解码器" }, { "Full Form (English)": "Address Decoder" }]) {
      const after = { ...before, ...change }
      expect(exportGlossaryCsv(source, [{ kind: "edit", slug: "decoder", before, after }])).toEqual(
        conflict,
      )
    }
    expect(exportGlossaryCsv(source, [{ kind: "delete", slug: "decoder", before }])).toEqual(
      conflict,
    )
  }
})

test("edits and renames same-named terms while keeping concurrent changes to their other cells", () => {
  const computational = term("Decoder", { Category: "computational" })
  const storage = term("Decoder", { Category: "contraptions; storage" })
  const latestComputational = { ...computational, French: "Décodeur" }
  // The manifest normalizes category spacing, but the source keeps its own.
  const latestStorage = { ...storage, Category: "contraptions;storage", German: "Decoder" }
  const result = exportGlossaryCsv(Papa.unparse([latestComputational, latestStorage]), [
    {
      kind: "edit",
      slug: "decoder",
      before: computational,
      after: { ...computational, "Full Form (English)": "Address Decoder" },
    },
    {
      kind: "edit",
      slug: "decoder-2",
      before: storage,
      after: { ...storage, Chinese: "解码器" },
    },
  ])

  expect(result.status).toBe("ready")
  if (result.status !== "ready") return
  expect(parseGlossaryCsv(result.csv).rows).toEqual([
    { ...latestComputational, "Full Form (English)": "Address Decoder" },
    { ...latestStorage, Chinese: "解码器" },
  ])
})

test("accepts a category change already upstream without claiming a different term", () => {
  const before = term("Decoder", { Category: "computational" })
  const after = { ...before, Category: "storage" }
  const edit = { kind: "edit", slug: "decoder", before, after } as const
  expect(exportGlossaryCsv(Papa.unparse([after]), [edit])).toEqual({ status: "unchanged" })
  expect(
    exportGlossaryCsv(Papa.unparse([{ ...after, Description: "Item decoder" }]), [edit]),
  ).toEqual({ status: "conflict", term: "Decoder" })
  // One upstream row cannot be both the recategorized term and the deleted one.
  expect(
    exportGlossaryCsv(Papa.unparse([after]), [
      edit,
      { kind: "delete", slug: "decoder-2", before: after },
    ]),
  ).toEqual({ status: "conflict", term: "Decoder" })
})

test("does not generate a replacement file for edits already present upstream", () => {
  const before = term("Piston")
  const after = { ...before, Chinese: "活塞" }
  const source = Papa.unparse([{ ...after, French: "Piston" }])
  expect(exportGlossaryCsv(source, [{ kind: "edit", slug: "piston", before, after }])).toEqual({
    status: "unchanged",
  })
})

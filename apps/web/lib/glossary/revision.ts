import type { GlossaryExport } from "@/lib/glossary/export"

export interface GlossaryLineChange {
  /** 1-based, as shown in GitHub's editor. */
  line: number
  before: string
  after: string
}

export interface ReadyGlossary {
  status: "ready"
  csv: string
  /** Git blob SHA of the upstream file that the CSV was prepared from. */
  revision: string
  /** Set only when the whole export changes a single line. */
  lineChange?: GlossaryLineChange
  pullsUrl: string
}

export type PreparedGlossary = Exclude<GlossaryExport, { status: "ready" }> | ReadyGlossary

/** Returns the change only if replacing one line of the source produces the whole export. */
export function findLineChange(source: string, csv: string): GlossaryLineChange | undefined {
  const before = source.split("\n")
  const after = csv.split("\n")
  if (before.length !== after.length) return undefined
  const index = before.findIndex((line, i) => line !== after[i])
  if (index === -1 || before.some((line, i) => i > index && line !== after[i])) return undefined
  return {
    line: index + 1,
    before: before[index].replace(/\r$/, ""),
    after: after[index].replace(/\r$/, ""),
  }
}

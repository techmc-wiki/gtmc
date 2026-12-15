import { collectDirectiveAttribute } from "./directive-references"

/** Collect `::ponder{src=...}` references from Markdown. */
export const collectPonderReferences = (markdown: string): string[] =>
  collectDirectiveAttribute(markdown, "ponder", "src")

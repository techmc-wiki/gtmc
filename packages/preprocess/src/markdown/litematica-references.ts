import { collectDirectiveAttribute } from "./directive-references"

/** Collect `::litematica{url=...}` references from Markdown. */
export const collectLitematicaReferences = (markdown: string): string[] =>
  collectDirectiveAttribute(markdown, "litematica", "url")

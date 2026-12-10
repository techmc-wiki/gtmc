import type { Sha } from "@gtmc/microtiming/wire"

/** Published microtiming objects are served from here; `objectPath` names each one below it. */
export const MICROTIMING_ASSET_ROUTE = "/microtiming-assets"

/**
 * One `::litematica` schematic that has a sibling `<name>.interaction.json`. A failed build keeps
 * the article rendering: the page falls back to the conventional viewer and shows `error`.
 */
export type MicrotimingIndexEntry = { manifest: Sha } | { error: string }

/** `data/microtiming-index.json`, keyed by the schematic's repository path (`normalizeSchematicRepoPath`). */
export type MicrotimingIndex = Record<string, MicrotimingIndexEntry>

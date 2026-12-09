import type { Sha } from "@gtmc/microtiming/wire"

/** Published simulation objects are served from here; `objectPath` names each one below it. */
export const SIM_ASSET_ROUTE = "/sim"

/**
 * One `::litematica` schematic that has a sibling `<name>.interaction.json`. A failed build keeps
 * the article rendering: the page falls back to the conventional viewer and shows `error`.
 */
export type SimIndexEntry = { manifest: Sha } | { error: string }

/** `data/sim-index.json`, keyed by the schematic's repository path (`normalizeSchematicRepoPath`). */
export type SimIndex = Record<string, SimIndexEntry>

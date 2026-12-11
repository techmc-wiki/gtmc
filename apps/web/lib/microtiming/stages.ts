import type { Phase } from "@gtmc/microtiming/wire"

/** Stages of one game tick in execution order; player input lands between ticks. */
export const STAGES = [
  "input",
  "tileTicks",
  "randomTicks",
  "blockEvents",
  "entities",
  "blockEntities",
] as const

export type Stage = (typeof STAGES)[number]

export const STAGE_OF_PHASE: Record<Phase, Stage> = {
  between_ticks: "input",
  "blockTicks.collect": "tileTicks",
  "blockTicks.run": "tileTicks",
  "fluidTicks.collect": "tileTicks",
  "fluidTicks.run": "tileTicks",
  randomTicks: "randomTicks",
  blockEvents: "blockEvents",
  entities: "entities",
  blockEntities: "blockEntities",
}

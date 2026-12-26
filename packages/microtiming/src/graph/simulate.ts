import { type GraphProjection, projectGraph } from "../artifacts/project"
import { parsePresentation } from "../import/presentation"
import type { GraphSidecar } from "../import/sidecar"
import { loadGraph } from "./load"

export interface CompileInput {
  /** Raw `.litematic` bytes, published unchanged. */
  blueprint: Uint8Array
  /** Raw `.interaction.json` bytes. */
  sidecar: Uint8Array
  /** Raw `.presentation.json` bytes; cues are resolved onto tracks, the intro onto the manifest. */
  presentation?: Uint8Array
}

/** Runs a graph simulation without publishing it. Throws `SimError` on the first problem. */
export function simulateGraph(input: CompileInput, sidecar: GraphSidecar): GraphProjection {
  const { blueprint, graph } = loadGraph(input.blueprint, sidecar)
  const presentation = input.presentation ? parsePresentation(input.presentation) : undefined
  return projectGraph(graph, { sidecar, blueprint, presentation })
}

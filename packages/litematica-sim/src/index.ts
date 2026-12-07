import { OBJECT_EXTENSION, objectPath, type Publication, publish } from "./artifacts/publish"
import { buildGraph } from "./graph/build"
import { coldWorld } from "./import/cold"
import { decodeLitematic } from "./import/litematic"
import { parseSidecar } from "./import/sidecar"
import { createRuleset, StateTable } from "./rules"
import type { SimContext } from "./world/world"

/** Identifies this compiler build in manifests; bump with any engine change. */
export const ENGINE_VERSION = "0.1.4"

export interface CompileInput {
  /** Raw `.litematic` bytes, published unchanged. */
  blueprint: Uint8Array
  /** Raw `.interaction.json` bytes. */
  sidecar: Uint8Array
}

/** Compiles one blueprint and its interaction declaration. Throws `SimError` on the first problem. */
export function compile(input: CompileInput): Publication {
  const sidecar = parseSidecar(input.sidecar)
  const blueprint = decodeLitematic(input.blueprint)
  const ruleset = createRuleset()
  const ctx: SimContext = {
    ruleset,
    states: new StateTable(ruleset),
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
  }
  const graph = buildGraph(ctx, sidecar, coldWorld(ctx, blueprint))
  return publish(graph, {
    sidecar,
    blueprint,
    blueprintBytes: input.blueprint,
    ruleset: ruleset.fingerprint,
    engineVersion: ENGINE_VERSION,
  })
}

export { SimError, type ErrorCode } from "./errors"
export { OBJECT_EXTENSION, objectPath, type Publication }
export type { ObjectKind, PublishedObject } from "./artifacts/publish"

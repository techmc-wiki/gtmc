import { OBJECT_EXTENSION, objectPath, type Publication, publish } from "./artifacts/publish"
import { loadGraph } from "./graph/load"

/** Identifies this compiler build in manifests; bump with any engine change. */
export const ENGINE_VERSION = "0.1.5"

export interface CompileInput {
  /** Raw `.litematic` bytes, published unchanged. */
  blueprint: Uint8Array
  /** Raw `.interaction.json` bytes. */
  sidecar: Uint8Array
}

/** Compiles one blueprint and its interaction declaration. Throws `SimError` on the first problem. */
export function compile(input: CompileInput): Publication {
  const { sidecar, blueprint, ruleset, graph } = loadGraph(input)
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

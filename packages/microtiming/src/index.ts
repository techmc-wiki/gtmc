import { type Publication, publish } from "./artifacts/publish"
import { loadGraph } from "./graph/load"

export interface CompileInput {
  /** Raw `.litematic` bytes, published unchanged. */
  blueprint: Uint8Array
  /** Raw `.interaction.json` bytes. */
  sidecar: Uint8Array
}

/** Compiles one blueprint and its interaction declaration. Throws `SimError` on the first problem. */
export function compile(input: CompileInput): Publication {
  const { sidecar, blueprint, graph } = loadGraph(input)
  return publish(graph, { sidecar, blueprint, blueprintBytes: input.blueprint })
}

export { OBJECT_EXTENSION, objectPath, type Publication } from "./artifacts/publish"
export { SimError, type ErrorCode } from "./errors"
export {
  type Anchor,
  type IntroCue,
  parsePresentation,
  type PresentationCue,
  type PresentationFile,
  resolveAnchor,
} from "./import/presentation"
export type { ObjectKind, PublishedObject } from "./artifacts/publish"

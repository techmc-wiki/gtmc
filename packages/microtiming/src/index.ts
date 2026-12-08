import { type Publication, publish } from "./artifacts/publish"
import { loadGraph } from "./graph/load"
import { parsePresentation } from "./import/presentation"

export interface CompileInput {
  /** Raw `.litematic` bytes, published unchanged. */
  blueprint: Uint8Array
  /** Raw `.interaction.json` bytes. */
  sidecar: Uint8Array
  /** Raw `.presentation.json` bytes; cues are resolved onto tracks, the intro onto the manifest. */
  presentation?: Uint8Array
}

/** Compiles one blueprint and its interaction declaration. Throws `SimError` on the first problem. */
export function compile(input: CompileInput): Publication {
  const { sidecar, blueprint, graph } = loadGraph(input)
  const presentation = input.presentation ? parsePresentation(input.presentation) : undefined
  return publish(graph, { sidecar, blueprint, blueprintBytes: input.blueprint, presentation })
}

export { OBJECT_EXTENSION, objectPath, type Publication } from "./artifacts/publish"
export { SimError, type ErrorCode } from "./errors"
export {
  type At,
  type IntroCue,
  matchAt,
  parsePresentation,
  type PresentationCue,
  type PresentationFile,
} from "./import/presentation"
export type { ObjectKind, PublishedObject } from "./artifacts/publish"

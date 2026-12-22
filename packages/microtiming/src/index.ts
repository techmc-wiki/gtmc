import { type Publication, publish, publishLive } from "./artifacts/publish"
import { SimError } from "./errors"
import { type CompileInput, simulateGraph } from "./graph/simulate"
import { decodeLitematic } from "./import/litematic"
import { type GraphSidecar, parseSidecar } from "./import/sidecar"
import { prepareLive } from "./live/context"
import { smokeLive } from "./live/smoke"

/** Compiles one blueprint and its interaction declaration. Throws `SimError` on the first problem. */
export function compile(input: CompileInput): Publication {
  const sidecar = parseSidecar(input.sidecar)
  if (sidecar.mode === "graph") return compileGraph(input, sidecar)
  if (input.presentation) {
    throw new SimError("E_INTERACTION_SCHEMA", "live mode does not use a presentation file", {
      pointer: "/mode",
    })
  }
  const blueprint = decodeLitematic(input.blueprint)
  const { ctx, cold, doors } = prepareLive(blueprint, sidecar)
  smokeLive(ctx, cold.record(), sidecar, doors)
  return publishLive(sidecar, input.blueprint, input.sidecar, cold.displayCells())
}

export function compileGraph(input: CompileInput, sidecar: GraphSidecar) {
  return publish(simulateGraph(input, sidecar), input.blueprint)
}

export type { CompileInput } from "./graph/simulate"
export { type Publication } from "./artifacts/publish"
export { OBJECT_EXTENSION, objectPath, type ObjectKind } from "./wire/object-path"
export { SimError, type ErrorCode } from "./errors"
export {
  type At,
  type IntroCue,
  matchAt,
  parsePresentation,
  type PresentationCue,
  type PresentationFile,
} from "./import/presentation"
export type { GraphPublication, PublishedObject } from "./artifacts/publish"
export type { LiveManifest, Manifest } from "./wire"

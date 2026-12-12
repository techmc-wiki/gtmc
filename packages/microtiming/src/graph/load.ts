import { coldWorld, resolveBots } from "../import/cold"
import { decodeLitematic } from "../import/litematic"
import type { GraphSidecar } from "../import/sidecar"
import { createRuleset, StateTable } from "../rules"
import type { SimContext } from "../world/world"
import { buildGraph } from "./build"

export function loadGraph(blueprintBytes: Uint8Array, sidecar: GraphSidecar) {
  const blueprint = decodeLitematic(blueprintBytes)
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const ctx: SimContext = {
    ruleset,
    states,
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
    carpet: sidecar.carpet,
    gamerules: sidecar.gamerules,
    frameWorkLimit: sidecar.frameWorkLimit,
    lightLevel: sidecar.lightLevel,
    bots: resolveBots({ ruleset, states }, sidecar.bots),
  }
  const graph = buildGraph(ctx, sidecar, coldWorld(ctx, blueprint))
  return { graph, blueprint }
}

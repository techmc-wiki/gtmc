import { coldWorld, resolveBots } from "../import/cold"
import { decodeLitematic } from "../import/litematic"
import { type ExploreOptions, parseSidecar } from "../import/sidecar"
import type { CompileInput } from "../index"
import { createRuleset, StateTable } from "../rules"
import type { SimContext } from "../world/world"
import { buildGraph } from "./build"

export function loadGraph(input: CompileInput, explore?: ExploreOptions) {
  const sidecar = parseSidecar(input.sidecar, explore)
  const blueprint = decodeLitematic(input.blueprint)
  const ruleset = createRuleset()
  const states = new StateTable(ruleset)
  const ctx: SimContext = {
    ruleset,
    states,
    bounds: sidecar.bounds,
    placementOffset: sidecar.placementOffset,
    carpet: sidecar.carpet,
    gamerules: sidecar.gamerules,
    bots: resolveBots({ ruleset, states }, sidecar.bots),
  }
  const graph = buildGraph(ctx, sidecar, coldWorld(ctx, blueprint))
  return { graph, sidecar, blueprint }
}

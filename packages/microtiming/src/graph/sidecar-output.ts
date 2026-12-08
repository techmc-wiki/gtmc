import { SimError } from "../errors"
import type { Sidecar } from "../import/sidecar"
import type { Graph } from "./build"

export function expandedSidecar(graph: Graph, sidecar: Sidecar): string {
  const { explore: _, nodes: _oldNodes, ...source } = sidecar.source
  const nodes: Record<string, { on: Record<string, { to: string }> } | { stop: true }> = {}
  for (const node of graph.nodes.values()) {
    if (node.decl.kind === "random" || node.randomTicks) {
      throw new SimError("E_RANDOM_NEEDS_EXPLORE", "keep the sidecar in explore form")
    }
    nodes[node.labels[0]!] = node.decl.kind === "stop" ? { stop: true } : { on: {} }
  }
  for (const edge of graph.edges) {
    const node = nodes[graph.nodes.get(edge.source)!.labels[0]!]!
    if ("on" in node) node.on[edge.actionId!] = { to: graph.nodes.get(edge.target)!.labels[0]! }
  }
  return `${JSON.stringify({ ...source, nodes }, null, 2)}\n`
}

import { SimError } from "../errors"
import type { EdgeDecl, GraphSidecar } from "../import/sidecar"
import type { Graph } from "./build"

export function expandedSidecar(graph: Graph, sidecar: GraphSidecar): string {
  const { explore: _, nodes: _oldNodes, ...source } = sidecar.source
  const nodes: Record<
    string,
    | { on: Record<string, { ticks?: number; to: string }> }
    | { next: Pick<EdgeDecl, "ticks" | "to"> }
    | { stop: true }
  > = {}
  for (const node of graph.nodes.values()) {
    if (node.decl.kind === "random" || node.decl.kind === "fork" || node.randomTicks) {
      throw new SimError("E_RANDOM_NEEDS_EXPLORE", "keep the sidecar in explore form")
    }
    const label = node.labels[0]!
    if (node.decl.kind === "stop") nodes[label] = { stop: true }
    else if (node.decl.kind === "next") {
      const { ticks, to } = node.decl.next
      nodes[label] = { next: { ticks, to } }
    } else nodes[label] = { on: {} }
  }
  for (const edge of graph.edges) {
    const label = graph.nodes.get(edge.source)!.labels[0]!
    const node = nodes[label]!
    if (!("on" in node) || edge.actionId === null) continue
    const to = graph.nodes.get(edge.target)!.labels[0]!
    if (edge.end !== "fixed") {
      node.on[edge.actionId] = { to }
      continue
    }
    const { tracks } = edge
    const ticks = "track" in tracks ? tracks.track.durationGt : tracks.lower.durationGt
    if ("upper" in tracks && tracks.upper.durationGt !== ticks) {
      throw new SimError("E_DOOR_HALF_STATE_MISMATCH", "keep the sidecar in explore form", {
        pointer: `/nodes/${label}/on/${edge.actionId}`,
      })
    }
    node.on[edge.actionId] = { ticks, to }
  }
  return `${JSON.stringify({ ...source, nodes }, null, 2)}\n`
}

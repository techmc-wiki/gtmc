import type { Change, Pos, State } from "../wire"
import type { Graph, GraphEdge, GraphNode } from "./build"

function displayKind(kind: GraphNode["decl"]["kind"]): string {
  switch (kind) {
    case "root":
      return "on"
    case "next":
    case "stop":
    case "random":
    case "fork":
      return kind
    default:
      return kind satisfies never
  }
}

function edgeLabel(node: Readonly<GraphNode>, edge: Readonly<GraphEdge>): string {
  if (edge.actionId !== null) return edge.actionId
  const { decl } = node
  if (decl.kind === "next") return "next"
  const declared = decl.kind === "random" || decl.kind === "fork" ? decl.branches : undefined
  const weighted =
    declared?.find(({ branch }) => branch === edge.id) ??
    node.randomTicks?.branches.find(({ branch }) => branch === edge.id)
  if (!weighted) throw new Error(`Missing weight for edge ${edge.id}`)
  return `random ${Math.round(weighted.weight * 100)}%`
}

function blockId(state: string): string {
  const bracket = state.indexOf("[")
  return bracket < 0 ? state : state.slice(0, bracket)
}

function describeChange(pos: Pos, from: State, to: State): string {
  const before = from?.replace(/^minecraft:/, "") ?? "air"
  const after = to?.replace(/^minecraft:/, "") ?? "air"
  const oldId = blockId(before)
  const newId = blockId(after)
  if (from === null || to === null || oldId !== newId) {
    return `    (${pos}) ${to === null ? oldId : newId} ${before} -> ${after}`
  }

  // A block's canonical states list the same properties in the same order.
  const start = oldId.length + 1
  const oldProps = before.slice(start, -1).split(",")
  const newProps = after.slice(start, -1).split(",")
  const pairs: string[] = []
  for (const [i, oldProp] of oldProps.entries()) {
    if (oldProp !== newProps[i]) pairs.push(`${oldProp} -> ${newProps[i]}`)
  }
  return `    (${pos}) ${newId} ${pairs.join(", ")}`
}

function appendChanges(
  lines: string[],
  cold: ReadonlyMap<string, Change>,
  cells: readonly Change[],
) {
  const seen = new Set<string>()
  const changes: { pos: Pos; before: State; after: State }[] = []
  for (const { pos, state } of cells) {
    const key = pos.join(",")
    seen.add(key)
    const before = cold.get(key)?.state ?? null
    if (before !== state) changes.push({ pos, before, after: state })
  }
  for (const [key, { pos, state }] of cold) {
    if (state !== null && !seen.has(key)) changes.push({ pos, before: state, after: null })
  }
  if (changes.length === 0) {
    lines.push("  same blocks as cold")
    return
  }
  lines.push("  changes from cold:")
  changes.sort(({ pos: a }, { pos: b }) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0])
  for (const { pos, before, after } of changes) {
    lines.push(describeChange(pos, before, after))
  }
}

/** Plain-text overview of a built graph for authors: nodes, their changes from cold, and edges. */
export function formatSummary(graph: Graph): string {
  const lines = [`${graph.nodes.size} nodes, ${graph.edges.length} branches`]
  const cold = new Map<string, Change>()
  for (const cell of graph.coldCells) cold.set(cell.pos.join(","), cell)
  for (const node of graph.nodes.values()) {
    const [label, ...aliases] = node.labels
    const isDefault = node.id === graph.defaultRootId
    lines.push(
      `[${label}]${aliases.length ? ` = ${aliases.join(", ")}` : ""} ${displayKind(node.decl.kind)}${isDefault ? " (default root)" : ""}`,
    )
    if (!isDefault) appendChanges(lines, cold, node.cells)
    for (const edge of graph.edges) {
      if (edge.source !== node.id) continue
      // A built graph binds each edge target before publishing the edge.
      const target = graph.nodes.get(edge.target)!
      const { tracks } = edge
      const ticks = "track" in tracks ? tracks.track.durationGt : tracks.lower.durationGt
      const duration =
        "upper" in tracks && tracks.upper.durationGt !== ticks
          ? `lower ${ticks} gt / upper ${tracks.upper.durationGt} gt`
          : `${ticks} gt`
      lines.push(`  ${edgeLabel(node, edge)} -> ${target.labels[0]}, ${duration}`)
    }
  }
  return lines.join("\n") + "\n"
}

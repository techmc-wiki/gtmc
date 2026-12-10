import type { InteractionManifest, ManifestNode, Sha } from "@gtmc/microtiming/wire"

/** `--color-tech-signal`; mermaid needs a concrete colour. */
const ACCENT = "#1d6a96"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

interface Edge {
  /** How the edge is taken: a declared input, the automatic continuation, or a random pick. */
  readonly kind: "input" | "auto" | "random"
  /** The single edge's name, or the random edge's weight. */
  readonly name: string
  readonly to: Sha
}

/** Outgoing edges of one node, with the branch resolved to the node it lands on. */
function edgesOf(manifest: InteractionManifest, node: ManifestNode, t: Translate): Edge[] {
  const edges: Edge[] = []
  const target = (branch: string): Sha | null => manifest.branches[branch]?.targetNodeId ?? null

  if ("on" in node) {
    for (const [action, branch] of Object.entries(node.on)) {
      const to = target(branch)
      if (to) edges.push({ kind: "input", name: action, to })
    }
  }
  if ("next" in node) {
    const to = target(node.next)
    if (to) edges.push({ kind: "auto", name: t("route.auto", "auto"), to })
  }
  if ("random" in node) {
    for (const choice of node.random) {
      const to = target(choice.branch)
      const share = Math.round(choice.weight * 100)
      if (to) edges.push({ kind: "random", name: `${t("route.random", "random")} ${share}%`, to })
    }
  }
  return edges
}

/** One name per route: the action itself, or a count when several inputs share it. */
function routeName(edges: Edge[], t: Translate): string {
  const [only] = edges
  if (only && edges.length === 1) return only.name
  const parts: string[] = []
  const inputs = edges.filter((edge) => edge.kind === "input").length
  const autos = edges.filter((edge) => edge.kind === "auto").length
  if (inputs > 0) parts.push(t("route.inputs", "{n} inputs", { n: inputs }))
  if (autos > 0) parts.push(t("route.auto", "auto"))
  for (const edge of edges) if (edge.kind === "random") parts.push(edge.name)
  return parts.join(" · ")
}

export interface GraphView {
  /** The mermaid flowchart, with the node the walk rests at marked `current`. */
  readonly source: string
  /** Mermaid node id (`nN`) to the published node it draws, so a click can jump there. */
  readonly nodeIds: ReadonlyMap<string, Sha>
}

/**
 * The published graph as a mermaid flowchart, with the node the walk rests at marked
 * `current`. Nodes are numbered breadth-first from the root so the shape is stable, and
 * `nodeIds` maps each drawn id back to the node behind it.
 */
export function graphViewOf(manifest: InteractionManifest, current: Sha, t: Translate): GraphView {
  const order: Sha[] = []
  const seen = new Set<Sha>()
  const queue: Sha[] = [manifest.defaultRootNodeId]
  seen.add(manifest.defaultRootNodeId)

  while (queue.length > 0) {
    const id = queue.shift()!
    order.push(id)
    const node = manifest.nodes[id]
    if (!node) continue
    for (const edge of edgesOf(manifest, node, t)) {
      if (seen.has(edge.to)) continue
      seen.add(edge.to)
      queue.push(edge.to)
    }
  }

  const key = new Map(order.map((id, index) => [id, `n${index}`]))
  // A long chain reads better stacked in the narrow route cell; short graphs stay horizontal.
  const lines = [`flowchart ${order.length > 3 ? "TB" : "LR"}`]
  order.forEach((_, index) => {
    const name =
      index === 0 ? t("route.start", "Start") : t("route.state", "State {n}", { n: index })
    lines.push(`  n${index}["${name.replaceAll('"', "'")}"]`)
  })

  // One arrow per source/target pair, its label joining every edge that takes that route.
  const routes = new Map<string, { from: string; to: string; edges: Edge[] }>()
  for (const id of order) {
    const node = manifest.nodes[id]
    const from = key.get(id)
    if (!node || !from) continue
    for (const edge of edgesOf(manifest, node, t)) {
      const to = key.get(edge.to)
      if (!to) continue
      const route = routes.get(`${from}:${to}`) ?? { from, to, edges: [] }
      route.edges.push(edge)
      routes.set(`${from}:${to}`, route)
    }
  }
  for (const route of routes.values()) {
    const name = routeName(route.edges, t).replaceAll('"', "'")
    lines.push(`  ${route.from} -->|"${name}"| ${route.to}`)
  }

  // Mermaid's classDef parser rejects var(), so the highlight carries the token's literal value.
  lines.push(`  classDef current stroke:${ACCENT},stroke-width:2px,color:${ACCENT}`)
  const mark = key.get(current)
  if (mark) lines.push(`  class ${mark} current`)
  return {
    source: lines.join("\n"),
    nodeIds: new Map([...key].map(([id, node]) => [node, id])),
  }
}

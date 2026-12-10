import type { InteractionManifest, ManifestNode, Sha } from "@gtmc/microtiming/wire"

/** `--color-tech-signal`; mermaid needs a concrete colour. */
const ACCENT = "#1d6a96"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

interface Edge {
  readonly label: string
  readonly to: Sha
}

/** Outgoing edges of one node, with the branch resolved to the node it lands on. */
function edgesOf(manifest: InteractionManifest, node: ManifestNode, t: Translate): Edge[] {
  const edges: Edge[] = []
  const target = (branch: string): Sha | null => manifest.branches[branch]?.targetNodeId ?? null

  if ("on" in node) {
    for (const [action, branch] of Object.entries(node.on)) {
      const to = target(branch)
      if (to) edges.push({ label: action, to })
    }
  }
  if ("next" in node) {
    const to = target(node.next)
    if (to) edges.push({ label: t("route.auto", "auto"), to })
  }
  if ("random" in node) {
    for (const choice of node.random) {
      const to = target(choice.branch)
      const share = Math.round(choice.weight * 100)
      if (to) edges.push({ label: `${t("route.random", "random")} ${share}%`, to })
    }
  }
  return edges
}

/**
 * The published graph as a mermaid flowchart, with the node the walk rests at marked
 * `current`. Nodes are numbered breadth-first from the root so the shape is stable.
 */
export function graphViewOf(manifest: InteractionManifest, current: Sha, t: Translate): string {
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
  const lines = ["flowchart LR"]
  order.forEach((_, index) => {
    const name =
      index === 0 ? t("route.start", "Start") : t("route.state", "State {n}", { n: index })
    lines.push(`  n${index}["${name.replaceAll('"', "'")}"]`)
  })

  // One arrow per source/target pair, its label joining every edge that takes that route.
  const routes = new Map<string, { from: string; to: string; labels: string[] }>()
  for (const id of order) {
    const node = manifest.nodes[id]
    const from = key.get(id)
    if (!node || !from) continue
    for (const edge of edgesOf(manifest, node, t)) {
      const to = key.get(edge.to)
      if (!to) continue
      const route = routes.get(`${from}:${to}`) ?? { from, to, labels: [] }
      route.labels.push(edge.label.replaceAll('"', "'"))
      routes.set(`${from}:${to}`, route)
    }
  }
  for (const route of routes.values()) {
    lines.push(`  ${route.from} -->|"${route.labels.join(" · ")}"| ${route.to}`)
  }

  // Mermaid's classDef parser rejects var(), so the highlight carries the token's literal value.
  lines.push(`  classDef current stroke:${ACCENT},stroke-width:2px,color:${ACCENT}`)
  const mark = key.get(current)
  if (mark) lines.push(`  class ${mark} current`)
  return lines.join("\n")
}

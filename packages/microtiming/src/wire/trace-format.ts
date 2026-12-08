import { EN, renderNode, ZH, type Catalog, type RenderContext } from "./messages"
import type { TraceFrame } from "./trace"
import { projectView, type TraceViewFrame, type TraceViewNode } from "./trace-view"

export type TraceTextOptions = Partial<RenderContext> & { effectiveOnly?: boolean }

function closingText(
  node: TraceViewNode,
  tree: boolean,
  compact: boolean,
  f: Catalog["fragments"],
): string {
  if (!node.closing) return ""
  if (node.key === "pp.group") return f.ppClosing
  if (node.key === "nc.call") {
    if (compact) return node.indent ? f.ncClosing(true) : ""
    return tree || node.params.core ? f.ncClosing(tree) : ""
  }
  if (node.key === "blockEvent.execute.begin") {
    const { reason } = node.params
    if (compact) return reason ? f.blockEventFailed(reason) : ""
    return f.blockEventClosing(tree, reason)
  }
  if (compact) return ""
  switch (node.key) {
    case "action.begin":
      return f.actionClosing(tree)
    case "tileTick.execute.begin":
      return f.tileTickClosing(tree)
    case "nc.respond.begin":
      return f.ncRespondClosing(tree)
    case "pp.call":
      return tree ? f.ppClosing : ""
    case "pp.respond.begin":
      return f.ppRespondClosing(tree, node.params.returned)
    case "ticker.execute.begin":
      return f.tickerClosing(
        tree,
        node.params.progress === null ? undefined : node.params.endProgress,
      )
    default:
      return ""
  }
}

/** Projects the published tree into the requested mode and lays out its text. */
export function formatTraceText(
  view: readonly TraceViewFrame[],
  {
    indexedLabels = false,
    style = "tree",
    lang = "zh",
    mode = "compact",
    effectiveOnly = false,
    placementOffset,
    worldOrigin,
  }: TraceTextOptions = {},
): string {
  const ctx: RenderContext = { indexedLabels, style, lang, mode, placementOffset, worldOrigin }
  const f = (lang === "zh" ? ZH : EN).fragments
  const tree = style === "tree"
  const compact = mode === "compact"
  const lines: string[] = []
  for (const { tick, action, player, roots } of projectView(view, { mode, effectiveOnly })) {
    const entry =
      compact && action
        ? f.actionHeader(action.id, f.label(action, ctx))
        : player
          ? f.playerHeader
          : ""
    lines.push(f.tick(tick) + entry)
    renderNodes(roots, 0, "", null)
  }
  return lines.length ? `${lines.join("\n")}\n` : ""

  function renderNodes(
    nodes: readonly TraceViewNode[],
    depth: number,
    prefix: string,
    parentLabel: string | null,
  ) {
    for (const [i, node] of nodes.entries()) {
      render(node, depth, prefix, i === nodes.length - 1, parentLabel)
    }
  }

  function render(
    node: TraceViewNode,
    depth: number,
    prefix: string,
    last: boolean,
    parentLabel: string | null,
    children = node.children,
  ) {
    const root = depth === 0
    const direction = node.key === "update.direction" || node.key === "update.run"
    const label =
      node.key === "pp.group" ||
      node.key === "update.run" ||
      node.key === "transfer.begin" ||
      (compact && node.key === "nc.call" && node.indent)
        ? null
        : f.label(node, ctx)
    const name = label === null ? "" : `[${label}] `
    const childPrefix = root ? "" : `${prefix}${direction ? "  " : last ? "    " : "│   "}`
    const lead = tree
      ? `${prefix}${direction ? "* " : root ? "" : last ? "└── " : "├── "}`
      : `${"  ".repeat(depth + 1)}${direction ? "* " : ""}`
    const heading = !direction && (!tree || root || label !== parentLabel) ? name : ""
    const colon = tree && root && !direction && children.length ? f.colon : ""
    const ineffective = node.effective ? "" : f.ineffective
    lines.push(`${lead}${heading}${renderNode(node, ctx)}${colon}${ineffective}`)

    const first = children[0]
    if (
      node.indent &&
      !tree &&
      !compact &&
      first?.key === "update.enqueue" &&
      first.params.entryKind === "SixWayEntry"
    ) {
      render(first, depth + 1, childPrefix, true, label, children.slice(1))
    } else {
      renderNodes(children, depth + 1, childPrefix, label)
    }

    const closing = closingText(node, tree, compact, f)
    if (closing) {
      const origin = !tree && "origin" in node.params ? f.origin(node.params.origin, ctx) : ""
      lines.push(
        tree
          ? `${childPrefix}* ${closing} *${ineffective}`
          : `${lead}${name}${closing}${origin}${ineffective}`,
      )
    }
  }
}

/** Preserves all wire fields, including B coordinates and local event IDs, in sidecar order. */
export function formatTraceJsonl(frames: readonly TraceFrame[]): string {
  const lines: string[] = []
  for (const frame of frames) {
    for (const { event, label, effective, depth } of frame.rows) {
      lines.push(JSON.stringify({ ...event, label, effective, depth }))
    }
  }
  return lines.length ? `${lines.join("\n")}\n` : ""
}

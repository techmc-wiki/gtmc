import type { TraceFrame } from "./trace"
import type { TraceViewFrame, TraceViewNode } from "./trace-view"

export type TraceTextOptions = { indexedLabels?: boolean; style?: "tree" | "indent" }

/** Renders the same view model consumed by the log panel. */
export function formatTraceText(
  view: readonly TraceViewFrame[],
  { indexedLabels = false, style = "tree" }: TraceTextOptions = {},
): string {
  const lines: string[] = []
  type Task = {
    node: TraceViewNode
    prefix: string
    depth: number
    last: boolean
    parentLabel?: string | null
    close?: true
  }
  const pending: Task[] = []
  const tree = style === "tree"
  for (const { tick, action, player, roots } of view) {
    const actionLabel =
      action && (indexedLabels ? (action.indexedLabel ?? action.label) : action.label)
    const entry = action
      ? ` 玩家操作：${action.id}${actionLabel ? ` @ ${actionLabel}` : ""}`
      : player
        ? " @玩家操作"
        : ""
    lines.push(`[游戏刻 ${tick}]${entry}`)
    for (let i = roots.length - 1; i >= 0; i--) {
      pending.push({ node: roots[i]!, prefix: "", depth: 0, last: true })
    }
    while (pending.length) {
      const { node, prefix, depth, last, parentLabel, close } = pending.pop()!
      const label = indexedLabels ? (node.indexedLabel ?? node.label) : node.label
      const noEffect = node.effective ? "" : " [无效]"
      const name = label === null ? "" : `[${label}] `
      if (close) {
        const closing = node.closing!
        const text = tree ? (closing.treeText ?? closing.text) : closing.text
        if (text) {
          lines.push(
            tree ? `${prefix}* ${text} *${noEffect}` : `${prefix}${name}${text}${noEffect}`,
          )
        }
        continue
      }
      const root = depth === 0
      const direction = node.kind === "update.direction" || node.kind === "update.run"
      const childPrefix = root ? "" : `${prefix}${direction ? "  " : last ? "    " : "│   "}`
      const lead = tree
        ? `${prefix}${direction ? "* " : root ? "" : last ? "└── " : "├── "}`
        : `${"  ".repeat(depth + 1)}${direction ? "* " : ""}`
      let text = tree ? (node.treeText ?? node.text) : node.text
      if (node.kind === "update.direction") {
        text = `${text}${label ? ` → ${label}` : ""}${node.changed ? ` → 改为 ${node.changed}` : ""}`
      } else if (node.kind !== "update.run" && (!tree || root || label !== parentLabel)) {
        text = name + text
      }
      const colon = tree && root && !direction && node.children.length ? "：" : ""
      lines.push(`${lead}${text}${colon}${noEffect}`)
      if (node.closing) {
        pending.push({ node, prefix: tree ? childPrefix : lead, depth, last: true, close: true })
      }
      const children = tree ? node.children : (node.indentChildren ?? node.children)
      for (let i = children.length - 1; i >= 0; i--) {
        pending.push({
          node: children[i]!,
          prefix: childPrefix,
          depth: depth + 1,
          last: i === children.length - 1,
          parentLabel: label,
        })
      }
    }
  }
  return lines.length ? `${lines.join("\n")}\n` : ""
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

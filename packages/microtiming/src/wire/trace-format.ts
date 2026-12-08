import {
  blockNeighborLabel,
  directionName,
  failureName,
  interpolate,
  positionText,
  sourceName,
  stackText,
  tickerReason,
  TRACE_FRAGMENTS,
  TRACE_MESSAGES,
  type TraceLang,
  type TraceMessage,
} from "./messages"
import type { TraceFrame } from "./trace"
import type { EventOrigin, TraceViewFrame, TraceViewNode } from "./trace-view"
import type { Pos } from "./types"

export type TraceTextOptions = {
  indexedLabels?: boolean
  style?: "tree" | "indent"
  lang?: TraceLang
  /** Compact (summary) layout; full shows registrations, dispatches and closings. */
  mode?: "compact" | "full"
  effectiveOnly?: boolean
  placementOffset?: Pos
  worldOrigin?: Pos
}

type Ctx = {
  lang: TraceLang
  compact: boolean
  tree: boolean
  indexed: boolean
  effectiveOnly: boolean
  coords: { placementOffset?: Pos; worldOrigin?: Pos }
  lines: string[]
}

function pick(message: TraceMessage, ctx: Ctx): string {
  if (ctx.tree) {
    return ctx.compact
      ? (message.compactTree ?? message.compact ?? message.tree ?? message.text)
      : (message.tree ?? message.text)
  }
  return ctx.compact ? (message.compact ?? message.text) : message.text
}

function originOf(node: TraceViewNode): EventOrigin | undefined {
  return "origin" in node.params ? node.params.origin : undefined
}

function hasSixWay(node: TraceViewNode): boolean {
  return node.children.some(
    (child) => child.key === "update.enqueue" && child.params.entryKind === "SixWayEntry",
  )
}

function listText(node: TraceViewNode, ctx: Ctx): string {
  if (node.key !== "ticker.register") return ""
  return TRACE_FRAGMENTS[ctx.lang][node.params.list]
}

function labelText(
  node: { label: string | null; labelEn?: string | null },
  lang: TraceLang,
): string | null {
  return lang === "en" ? (node.labelEn ?? node.label) : node.label
}

function nodeText(node: TraceViewNode, ctx: Ctx): string {
  const lang = ctx.lang
  const message = TRACE_MESSAGES[lang][node.key]
  const coords = ctx.coords
  switch (node.key) {
    case "action.begin": {
      const template = node.params.half ? (message.halfText ?? message.text) : pick(message, ctx)
      return interpolate(template, {
        actionId: node.params.actionId,
        half: node.params.half ?? null,
      })
    }
    case "nc.call": {
      const params = node.params
      if (!params.pos) {
        return interpolate(message.noPos ?? message.text, { source: sourceName(params.source) })
      }
      const core = params.core
      const template = core
        ? ctx.compact
          ? (message.coreCompact ?? message.coreText ?? message.text)
          : (message.coreText ?? message.text)
        : pick(message, ctx)
      return interpolate(template, {
        pos: positionText(params.pos, coords),
        source: sourceName(params.source),
      })
    }
    case "nc.dispatch":
      return node.params.directionFromCore
        ? interpolate(message.directionText ?? message.text, {
            directionFromCore: node.params.directionFromCore,
          })
        : pick(message, ctx)
    case "pp.call": {
      const params = node.params
      const template =
        params.mode === "direct" ? (message.directText ?? message.text) : pick(message, ctx)
      const text = interpolate(template, {
        neighborLabel: blockNeighborLabel(params.neighborState, params.neighborPos, coords),
      })
      return ctx.compact && params.changed
        ? text + interpolate(TRACE_FRAGMENTS[lang].changed, { changed: params.changed })
        : text
    }
    case "pp.respond.begin":
      return interpolate(pick(message, ctx), {
        callbackDirection: node.params.callbackDirection,
      })
    case "pp.group":
      return interpolate(pick(message, ctx), { pos: positionText(node.params.pos, coords) })
    case "world.inventory":
      return interpolate(pick(message, ctx), {
        slot: node.params.slot,
        before: stackText(node.params.before, lang, ctx.compact),
        after: stackText(node.params.after, lang, ctx.compact),
      })
    case "world.write": {
      const params = node.params
      if (params.changed === "") return message.unchanged ?? ""
      return (
        interpolate(pick(message, ctx), { changed: params.changed }) +
        (!ctx.compact && params.player ? TRACE_FRAGMENTS[lang].playerHeader : "")
      )
    }
    case "dispense":
      return node.params.slot < 0
        ? (message.empty ?? "")
        : interpolate(pick(message, ctx), { slot: node.params.slot })
    case "ticker.register": {
      const template = node.params.replaced
        ? (message.replacedText ?? message.text)
        : pick(message, ctx)
      return interpolate(template, { list: listText(node, ctx) })
    }
    case "ticker.remove":
      return interpolate(pick(message, ctx), {
        reason: tickerReason(node.params.reason, lang),
      })
    case "blockEvent.execute.begin":
      return interpolate(pick(message, ctx), {
        eventType: node.params.eventType,
        data: node.params.data,
      })
    case "blockEvent.enqueue":
    case "blockEvent.duplicate":
    case "blockEvent.dequeue":
    case "blockEvent.reject":
    case "blockEvent.skip":
      return interpolate(pick(message, ctx), {
        eventType: node.params.eventType,
        data: node.params.data,
      })
    case "update.direction":
      return (
        directionName(node.params.direction, lang) +
        (!ctx.compact && node.params.outside ? TRACE_FRAGMENTS[lang].outside : "")
      )
    case "update.run":
      return `[${node.params.directions.map((dir) => directionName(dir, lang)).join(", ")}]`
    case "tileTick.query":
      return interpolate(pick(message, ctx), {
        query: node.params.query,
        result: node.params.result,
      })
    case "update.enqueue":
      return interpolate(pick(message, ctx), { entryKind: node.params.entryKind })
    case "tileTick.limit":
      return interpolate(pick(message, ctx), {
        completed: node.params.completed,
        limit: node.params.limit,
      })
    case "tileTick.enqueue":
    case "tileTick.duplicate":
    case "tileTick.reject":
      return interpolate(pick(message, ctx), {
        dueTick: node.params.dueTick,
        delay: node.params.delay,
        priority: node.params.priority,
      })
    case "world.comparatorOutput":
      return interpolate(pick(message, ctx), {
        before: node.params.before,
        after: node.params.after,
      })
    case "ticker.execute.begin":
      return interpolate(pick(message, ctx), { progress: node.params.progress })
    case "noteParticle":
      return interpolate(pick(message, ctx), { note: node.params.note })
    default:
      return interpolate(pick(message, ctx), {})
  }
}

function closingText(node: TraceViewNode, ctx: Ctx): string | null {
  const lang = ctx.lang
  const message = TRACE_MESSAGES[lang][node.key]
  if (node.key === "pp.group") return message.closing ?? null
  if (node.key === "nc.call") {
    if (ctx.compact) {
      return node.params.core && hasSixWay(node) ? (message.closingTree ?? null) : null
    }
    if (!ctx.tree && !node.params.core) return null
    return ctx.tree ? (message.closingTree ?? null) : (message.closing ?? null)
  }
  if (node.key === "pp.call") {
    if (ctx.compact || !node.closing) return null
    return ctx.tree ? (message.closingTree ?? null) : null
  }
  if (node.key === "blockEvent.execute.begin") {
    const params = node.params
    if (ctx.compact) {
      return params.handled === false && node.reason
        ? interpolate(message.failedCompact ?? "", { reason: failureName(node.reason, lang) })
        : null
    }
    if (!node.closing) return null
    if (params.handled === false && node.reason) {
      const template = ctx.tree ? message.failedClosingTree : message.failedClosing
      return interpolate(template ?? "", { reason: failureName(node.reason, lang) })
    }
    return ctx.tree ? (message.closingTree ?? null) : (message.closing ?? null)
  }
  if (node.key === "ticker.execute.begin") {
    if (ctx.compact || !node.closing) return null
    const params = node.params
    const template =
      params.endProgress !== undefined
        ? ctx.tree
          ? message.closingProgressTree
          : message.closingProgress
        : ctx.tree
          ? message.closingTree
          : message.closing
    return interpolate(template ?? "", { endProgress: params.endProgress ?? null })
  }
  if (!ctx.compact && node.closing) {
    if (node.key === "pp.respond.begin") {
      const template = ctx.tree ? message.closingTree : message.closing
      return interpolate(template ?? "", { returned: node.params.returned ?? "minecraft:air" })
    }
    if (node.key === "action.begin") {
      return ctx.tree ? (message.closingTree ?? null) : (message.closing ?? null)
    }
    if (node.key === "tileTick.execute.begin" || node.key === "nc.respond.begin") {
      return ctx.tree ? (message.closingTree ?? null) : (message.closing ?? null)
    }
  }
  return null
}

function originSuffix(node: TraceViewNode, ctx: Ctx): string {
  if (ctx.compact) return ""
  const origin = originOf(node)
  if (origin === undefined) return ""
  const fragment = TRACE_FRAGMENTS[ctx.lang]
  return origin === "checkpoint"
    ? fragment.originCheckpoint
    : interpolate(fragment.originTick, { tick: origin[0] })
}

function visibleList(nodes: readonly TraceViewNode[], ctx: Ctx): TraceViewNode[] {
  const out: TraceViewNode[] = []
  for (const node of nodes) {
    if (!ctx.compact) {
      if (node.summary) {
        out.push(...visibleList(node.children, ctx))
        continue
      }
      if (ctx.effectiveOnly && !node.effective) continue
      out.push(node)
      continue
    }
    if (node.key === "action.begin") {
      out.push(...visibleList(node.children, ctx))
      continue
    }
    if (node.summary) {
      out.push(node)
      continue
    }
    if (node.key === "pp.group" && !node.effective && !node.containsFailure) continue
    if (node.prunable) {
      out.push(...visibleList(node.children, ctx))
      continue
    }
    if (!(node.effective || node.failure || node.containsFailure)) continue
    out.push(node)
  }
  return out
}

function renderNodes(
  nodes: TraceViewNode[],
  depth: number,
  treePrefix: string,
  parentLabel: string | null,
  ctx: Ctx,
) {
  for (const [i, node] of nodes.entries()) {
    renderNode(node, depth, treePrefix, i === nodes.length - 1, parentLabel, ctx)
  }
}

function renderNode(
  node: TraceViewNode,
  depth: number,
  treePrefix: string,
  last: boolean,
  parentLabel: string | null,
  ctx: Ctx,
  override?: readonly TraceViewNode[],
) {
  const root = depth === 0
  const direction = node.kind === "update.direction" || node.kind === "update.run"
  const childPrefix = root ? "" : `${treePrefix}${direction ? "  " : last ? "    " : "│   "}`
  const lead = ctx.tree
    ? `${treePrefix}${direction ? "* " : root ? "" : last ? "└── " : "├── "}`
    : `${"  ".repeat(depth + 1)}${direction ? "* " : ""}`
  const label = ctx.indexed
    ? (node.indexedLabel ?? labelText(node, ctx.lang))
    : labelText(node, ctx.lang)
  const name = label === null ? "" : `[${label}] `
  const noEffect = node.effective ? "" : TRACE_FRAGMENTS[ctx.lang].ineffective

  let text = nodeText(node, ctx)
  if (node.key === "update.direction") {
    text = `${text}${label ? ` → ${label}` : ""}${
      ctx.compact && node.params.changed
        ? interpolate(TRACE_FRAGMENTS[ctx.lang].changed, { changed: node.params.changed })
        : ""
    }`
  } else if (node.kind !== "update.run" && (!ctx.tree || root || label !== parentLabel)) {
    const suppress =
      ctx.compact && node.key === "nc.call" && node.params.core === true && hasSixWay(node)
    if (!suppress) text = name + text
  }
  text += originSuffix(node, ctx)

  const source = override ?? node.children
  const children = visibleList(source, ctx)
  const colon =
    ctx.tree && root && !direction && children.length ? TRACE_FRAGMENTS[ctx.lang].colon : ""
  ctx.lines.push(`${lead}${text}${colon}${noEffect}`)

  if (node.indent && !ctx.tree && !ctx.compact && children.length) {
    const [registration, ...rest] = children
    renderNode(registration!, depth + 1, childPrefix, true, label, ctx, rest)
  } else {
    renderNodes(children, depth + 1, childPrefix, label, ctx)
  }

  const closing = closingText(node, ctx)
  if (closing !== null && closing !== "") {
    const suffix = !ctx.compact && !ctx.tree && node.closing ? originSuffix(node, ctx) : ""
    ctx.lines.push(
      ctx.tree
        ? `${childPrefix}* ${closing} *${noEffect}`
        : `${lead}${name}${closing}${suffix}${noEffect}`,
    )
  }
}

/** Renders the view with the shared zh/en catalog; zh in detail/compact matches the legacy log. */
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
  const ctx: Ctx = {
    lang,
    compact: mode !== "full",
    tree: style === "tree",
    indexed: indexedLabels,
    effectiveOnly,
    coords: { placementOffset, worldOrigin },
    lines: [],
  }
  const fragment = TRACE_FRAGMENTS[lang]
  for (const frame of view) {
    const roots = visibleList(frame.roots, ctx)
    if (!roots.length) continue
    const actionLabel =
      frame.action &&
      (indexedLabels
        ? (frame.action.indexedLabel ?? labelText(frame.action, lang))
        : labelText(frame.action, lang))
    const entry =
      ctx.compact && frame.action
        ? interpolate(fragment.actionHeader, { id: frame.action.id }) +
          (actionLabel ? interpolate(fragment.actionLabel, { label: actionLabel }) : "")
        : frame.player
          ? fragment.playerHeader
          : ""
    ctx.lines.push(`${interpolate(fragment.tick, { tick: frame.tick })}${entry}`)
    renderNodes(roots, 0, "", null, ctx)
  }
  return ctx.lines.length ? `${ctx.lines.join("\n")}\n` : ""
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

import { SimError } from "../errors"
import { ACTION_TYPES, type ActionType, type DoorHalf, MAX_EDGE_GT, type Pos } from "../wire"
import { isRecord } from "../wire/check"
import { LIMITS } from "./litematic"

export interface EdgeDecl {
  ticks: "quiet" | number
  to: string
  maxLaps?: number
  pointer: string
}
export type NodeDecl =
  | { kind: "root"; on: Map<string, EdgeDecl> }
  | { kind: "next"; next: EdgeDecl }
  | { kind: "stop" }
export interface ActionDecl {
  type: ActionType
  /** Simulation coordinates `B`. */
  at: Pos
  half?: DoorHalf
}
/** A validated sidecar. Positions are already in simulation coordinates `B = S + placementOffset`. */
export interface Sidecar {
  bounds: { min: Pos; max: Pos }
  placementOffset: Pos
  defaultRoot: string
  actions: Map<string, ActionDecl>
  nodes: Map<string, NodeDecl>
}

const LABEL = /^[a-z][a-z0-9-]{0,47}$/
const WORLD_XZ = 30_000_000
const WORLD_MIN_Y = -64
const WORLD_MAX_Y = 320

const schema = (pointer: string, message: string): never => {
  throw new SimError("E_INTERACTION_SCHEMA", message, { pointer })
}

/** JSON parser that rejects duplicate keys, which `JSON.parse` silently collapses. */
export function parseStrictJson(text: string): unknown {
  let at = 0
  const bad = (message: string, pointer?: string): never => {
    throw new SimError(
      "E_INTERACTION_JSON",
      `${message} at offset ${at}`,
      pointer ? { pointer } : {},
    )
  }
  const ws = () => {
    while (at < text.length && " \t\n\r".includes(text[at]!)) at++
  }
  const value = (pointer: string): unknown => {
    ws()
    const c = text[at]
    if (c === "{") {
      at++
      const out: Record<string, unknown> = {}
      ws()
      if (text[at] === "}") return (at++, out)
      for (;;) {
        ws()
        if (text[at] !== '"') bad("expected key")
        const key = string()
        const child = `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`
        if (Object.hasOwn(out, key)) bad(`duplicate key "${key}"`, child)
        ws()
        if (text[at++] !== ":") bad("expected ':'")
        out[key] = value(child)
        ws()
        const sep = text[at++]
        if (sep === "}") return out
        if (sep !== ",") bad("expected ',' or '}'")
      }
    }
    if (c === "[") {
      at++
      const out: unknown[] = []
      ws()
      if (text[at] === "]") return (at++, out)
      for (;;) {
        out.push(value(`${pointer}/${out.length}`))
        ws()
        const sep = text[at++]
        if (sep === "]") return out
        if (sep !== ",") bad("expected ',' or ']'")
      }
    }
    if (c === '"') return string()
    const literal = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      text.slice(at, at + 64),
    )
    if (!literal) return bad("unexpected token")
    at += literal[0].length
    return JSON.parse(literal[0])
  }
  const string = (): string => {
    const start = at++
    while (at < text.length && text[at] !== '"') {
      if (text[at] === "\\") at++
      at++
    }
    if (at >= text.length) bad("unterminated string")
    at++
    try {
      return JSON.parse(text.slice(start, at)) as string
    } catch {
      return bad("invalid string")
    }
  }
  const result = value("")
  ws()
  if (at !== text.length) bad("trailing characters")
  return result
}

function fields(v: unknown, pointer: string, required: string[], optional: string[] = []) {
  if (!isRecord(v)) return schema(pointer, "expected object")
  for (const key of Object.keys(v)) {
    if (!required.includes(key) && !optional.includes(key)) {
      schema(`${pointer}/${key}`, "unknown field")
    }
  }
  for (const key of required) if (!(key in v)) schema(`${pointer}/${key}`, "missing field")
  return v
}

function intIn(v: unknown, pointer: string, min: number, max: number): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
    ? v
    : schema(pointer, `expected integer in [${min}, ${max}]`)
}

function triple(v: unknown, pointer: string): Pos {
  if (!Array.isArray(v) || v.length !== 3) return schema(pointer, "expected [x, y, z]")
  return v.map((c, i) => intIn(c, `${pointer}/${i}`, -(2 ** 31), 2 ** 31 - 1)) as Pos
}

const add = (a: Pos, b: Pos): Pos => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

function label(key: string, pointer: string) {
  if (!LABEL.test(key)) schema(pointer, `"${key}" does not match [a-z][a-z0-9-]{0,47}`)
  return key
}

function edge(v: unknown, pointer: string, manual: boolean): EdgeDecl {
  const e = fields(
    v,
    pointer,
    manual ? ["to"] : ["ticks", "to"],
    manual ? ["ticks"] : ["ticks", "maxLaps"],
  )
  let ticks: EdgeDecl["ticks"]
  if (manual && (e.ticks === undefined || e.ticks === "quiet")) ticks = "quiet"
  else ticks = intIn(e.ticks, `${pointer}/ticks`, 1, MAX_EDGE_GT)
  if (typeof e.to !== "string") return schema(`${pointer}/to`, "expected node label")
  const out: EdgeDecl = { ticks, to: e.to, pointer }
  if (e.maxLaps !== undefined) out.maxLaps = intIn(e.maxLaps, `${pointer}/maxLaps`, 1, 16)
  return out
}

export function parseSidecar(bytes: Uint8Array): Sidecar {
  if (bytes.length > LIMITS.sidecarBytes) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "interaction file too large", {
      completed: bytes.length,
      limit: LIMITS.sidecarBytes,
    })
  }
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    throw new SimError("E_INTERACTION_JSON", "interaction file is not UTF-8")
  }
  const root = fields(
    parseStrictJson(text),
    "",
    ["version", "bounds", "defaultRoot", "nodes"],
    ["actions", "placementOffset"],
  )
  if (root.version !== 1) schema("/version", "expected 1")
  const offset =
    root.placementOffset === undefined
      ? ([0, 0, 0] as Pos)
      : triple(root.placementOffset, "/placementOffset")
  const b = fields(root.bounds, "/bounds", ["min", "max"])
  const min = add(triple(b.min, "/bounds/min"), offset)
  const max = add(triple(b.max, "/bounds/max"), offset)
  checkDomain(min, max)

  const actions = new Map<string, ActionDecl>()
  if (root.actions !== undefined) {
    if (!isRecord(root.actions)) schema("/actions", "expected object")
    for (const [id, raw] of Object.entries(root.actions as Record<string, unknown>)) {
      const p = `/actions/${id}`
      label(id, p)
      const a = fields(raw, p, ["type", "at"], ["half"])
      if (!ACTION_TYPES.includes(a.type as ActionType)) {
        schema(`${p}/type`, `expected one of ${ACTION_TYPES.join("|")}`)
      }
      const decl: ActionDecl = {
        type: a.type as ActionType,
        at: add(triple(a.at, `${p}/at`), offset),
      }
      if (a.half !== undefined) {
        if (decl.type !== "door") schema(`${p}/half`, "only doors take half")
        if (a.half !== "lower" && a.half !== "upper") schema(`${p}/half`, "expected lower|upper")
        decl.half = a.half as DoorHalf
      }
      actions.set(id, decl)
    }
  }

  if (!isRecord(root.nodes)) return schema("/nodes", "expected object")
  const nodes = new Map<string, NodeDecl>()
  for (const [name, raw] of Object.entries(root.nodes)) {
    const p = `/nodes/${name}`
    label(name, p)
    if (isRecord(raw) && "on" in raw) {
      const n = fields(raw, p, ["on"])
      if (!isRecord(n.on) || Object.keys(n.on).length === 0) {
        schema(`${p}/on`, "expected non-empty object")
      }
      const on = new Map<string, EdgeDecl>()
      for (const [actionId, e] of Object.entries(n.on as Record<string, unknown>)) {
        on.set(label(actionId, `${p}/on/${actionId}`), edge(e, `${p}/on/${actionId}`, true))
      }
      nodes.set(name, { kind: "root", on })
    } else if (isRecord(raw) && "next" in raw) {
      nodes.set(name, {
        kind: "next",
        next: edge(fields(raw, p, ["next"]).next, `${p}/next`, false),
      })
    } else {
      if (fields(raw, p, ["stop"]).stop !== true) schema(`${p}/stop`, "expected true")
      nodes.set(name, { kind: "stop" })
    }
  }

  for (const [name, n] of nodes) {
    const edges = n.kind === "root" ? [...n.on] : n.kind === "next" ? [[null, n.next] as const] : []
    for (const [actionId, e] of edges) {
      if (actionId !== null && !actions.has(actionId)) {
        throw new SimError("E_UNKNOWN_ACTION", `unknown action "${actionId}"`, {
          pointer: `/nodes/${name}/on/${actionId}`,
        })
      }
      if (!nodes.has(e.to)) {
        throw new SimError("E_UNKNOWN_NODE", `unknown node "${e.to}"`, {
          pointer: `${e.pointer}/to`,
        })
      }
    }
  }
  if (typeof root.defaultRoot !== "string" || !nodes.has(root.defaultRoot)) {
    throw new SimError("E_UNKNOWN_NODE", "defaultRoot names no node", { pointer: "/defaultRoot" })
  }
  if (nodes.get(root.defaultRoot)!.kind !== "root") {
    schema("/defaultRoot", "default root must declare on")
  }

  return {
    bounds: { min, max },
    placementOffset: offset,
    defaultRoot: root.defaultRoot,
    actions,
    nodes,
  }
}

const inWorld = (c: number, axis: number) =>
  axis === 1 ? c >= WORLD_MIN_Y && c < WORLD_MAX_Y : c >= -WORLD_XZ && c < WORLD_XZ

function checkDomain(min: Pos, max: Pos) {
  for (const p of [min, max]) {
    if (!p.every(inWorld)) {
      throw new SimError("E_IMPORT_COORDINATE", "bounds outside the world", {
        pointer: "/bounds",
        pos: p,
      })
    }
  }
  if (min.some((c, a) => c > max[a]!)) {
    throw new SimError("E_IMPORT_COORDINATE", "bounds min exceeds max", { pointer: "/bounds" })
  }
  const volume = (max[0] - min[0] + 1) * (max[1] - min[1] + 1) * (max[2] - min[2] + 1)
  if (volume > LIMITS.totalVolume) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "simulation domain too large", {
      pointer: "/bounds",
      completed: volume,
      limit: LIMITS.totalVolume,
    })
  }
}

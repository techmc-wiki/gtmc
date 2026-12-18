import type { BotCondition, BotStage, BotUse } from "../entity/types"
import { SimError } from "../errors"
import {
  CARPET_RULES,
  type CarpetRules,
  DEFAULT_GAME_RULES,
  GAME_RULES,
  type GameRules,
} from "../rules/registry"
import {
  ACTION_TYPES,
  type ActionType,
  type DoorHalf,
  isRecord,
  MAX_EDGE_GT,
  type Pos,
} from "../wire"
import { FRAME_WORK_LIMIT } from "../world/world"
import { LIMITS } from "./litematic"

export interface EdgeDecl {
  ticks: "quiet" | number
  to: string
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
  /** Buttons only: end the run when its release tick is all that is left, leaving it pressed. */
  cutUnpress?: true
}
/** A carpet fake player that places `block` at the first placeable `at` instead of tracing its look. */
export interface BotDecl {
  stage: BotStage
  use: BotUse
  /** Full block state, as in a palette: `minecraft:oak_sapling[stage=0]`. Resolved at compile. */
  block: string
  /** Simulation coordinates `B`, inside `bounds`, tried in order. */
  at: Pos[]
  /** All must hold for the bot to act; empty when absent. */
  when: BotCondition[]
  /** Ticks in which `when` holds that pass before the bot starts; 0 when absent. */
  delay: number
}
/**
 * How random draws build: `enumerate` branches every draw (picks fully, streams as `samples`
 * seeded samples); `seeds` forks N seeds only after clicks and at repeated states, and draws
 * everything else from the seed.
 */
export type RandomMode = { kind: "enumerate"; samples: number } | { kind: "seeds"; seeds: number }
/** A validated sidecar. Positions are already in simulation coordinates `B = S + placementOffset`. */
interface SidecarBase {
  bounds: { min: Pos; max: Pos }
  placementOffset: Pos
  carpet: CarpetRules
  gamerules: GameRules
  /** Work items allowed per frame (`SimContext.frameWorkLimit`). */
  frameWorkLimit: number
  /** `SimContext.lightLevel`. */
  lightLevel: number
  actions: Map<string, ActionDecl>
  /** In declaration order, which is their order in the entity tick list. */
  bots: Map<string, BotDecl>
  source: Record<string, unknown>
}

export interface GraphSidecar extends SidecarBase {
  mode: "graph"
  random: RandomMode
  defaultRoot: string
  nodes: Map<string, NodeDecl>
  explore?: string[]
}

export interface LiveSidecar extends SidecarBase {
  mode: "live"
  seed: number
}

export type Sidecar = GraphSidecar | LiveSidecar

const ACTION_ID = /^[a-z][a-z0-9-]{0,47}$/
export const NODE_LABEL = /^[a-z][a-z0-9.-]{0,127}$/
const WORLD_XZ = 30_000_000
const WORLD_MIN_Y = -64
const WORLD_MAX_Y = 320

function schema(pointer: string, message: string): never {
  throw new SimError("E_INTERACTION_SCHEMA", message, { pointer })
}

export const pointerKey = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1")

/** JSON parser that rejects duplicate keys, which `JSON.parse` silently collapses. */
export function parseStrictJson(text: string, file?: string): unknown {
  let at = 0
  function bad(message: string, pointer?: string): never {
    throw new SimError(
      "E_INTERACTION_JSON",
      `${file ? `${file} file: ` : ""}${message} at offset ${at}`,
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
      const out: Record<string, unknown> = Object.create(null)
      ws()
      if (text[at] === "}") return (at++, out)
      for (;;) {
        ws()
        if (text[at] !== '"') bad("expected key")
        const key = string()
        const child = `${pointer}/${pointerKey(key)}`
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

export function fields(v: unknown, pointer: string, required: string[], optional: string[] = []) {
  if (!isRecord(v)) return schema(pointer, "expected object")
  for (const key of Object.keys(v)) {
    if (!required.includes(key) && !optional.includes(key)) {
      schema(`${pointer}/${pointerKey(key)}`, "unknown field")
    }
  }
  for (const key of required) if (!(key in v)) schema(`${pointer}/${key}`, "missing field")
  return v
}

export function intIn(v: unknown, pointer: string, min: number, max: number): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
    ? v
    : schema(pointer, `expected integer in [${min}, ${max}]`)
}

const i32 = (v: unknown, pointer: string) => intIn(v, pointer, -(2 ** 31), 2 ** 31 - 1)

export function triple(v: unknown, pointer: string): Pos {
  if (!Array.isArray(v) || v.length !== 3) return schema(pointer, "expected [x, y, z]")
  return [i32(v[0], `${pointer}/0`), i32(v[1], `${pointer}/1`), i32(v[2], `${pointer}/2`)]
}

const isActionType = (v: unknown): v is ActionType =>
  typeof v === "string" && ACTION_TYPES.some((type) => type === v)

const add = (a: Pos, b: Pos): Pos => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]

function label(key: unknown, pointer: string, pattern: RegExp): string {
  if (typeof key !== "string" || !pattern.test(key)) {
    return schema(pointer, `expected label matching ${pattern.source}`)
  }
  return key
}

function edge(v: unknown, pointer: string, manual: boolean): EdgeDecl {
  const e = fields(v, pointer, manual ? ["to"] : ["ticks", "to"], manual ? ["ticks"] : [])
  let ticks: EdgeDecl["ticks"]
  if (manual && (e.ticks === undefined || e.ticks === "quiet")) ticks = "quiet"
  else ticks = intIn(e.ticks, `${pointer}/ticks`, manual ? 0 : 1, MAX_EDGE_GT)
  return { ticks, to: label(e.to, `${pointer}/to`, NODE_LABEL), pointer }
}

export interface ExploreOptions {
  actions?: string[]
  fresh?: boolean
}

export function readStrictJson(bytes: Uint8Array, file: "interaction" | "presentation"): unknown {
  if (bytes.length > LIMITS.sidecarBytes) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", `${file} file too large`, {
      completed: bytes.length,
      limit: LIMITS.sidecarBytes,
    })
  }
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    throw new SimError("E_INTERACTION_JSON", `${file} file is not UTF-8`)
  }
  return parseStrictJson(text, file === "presentation" ? file : undefined)
}

export function parseSidecar(bytes: Uint8Array, options?: ExploreOptions): Sidecar {
  const json = readStrictJson(bytes, "interaction")
  if (!isRecord(json)) return schema("", "expected object")
  const mode = json.mode === undefined ? "graph" : json.mode
  if (mode !== "graph" && mode !== "live") schema("/mode", "expected graph|live")
  const root = fields(json, "", mode === "graph" ? ["bounds", "defaultRoot"] : ["bounds"], [
    "mode",
    "actions",
    "bots",
    "placementOffset",
    "rules",
    "gamerules",
    "frameWorkLimit",
    "lightLevel",
    ...(mode === "graph" ? ["nodes", "explore", "randomSamples"] : ["seed", "defaultRoot"]),
  ])
  const carpet: Record<(typeof CARPET_RULES)[number], boolean> = {
    hopperCounters: false,
    hopperCountersUnlimitedSpeed: false,
    hopperNoItemCost: false,
    dispenserNoItemCost: false,
    dropperNoItemCost: false,
    explosionNoBlockDamage: false,
    redstoneTorchNoBurnout: false,
    leavesNoDecay: false,
  }
  if (root.rules !== undefined) {
    const rules = fields(root.rules, "/rules", [], [...CARPET_RULES])
    for (const key of CARPET_RULES) {
      const value = rules[key]
      if (value === undefined) continue
      if (typeof value !== "boolean") schema(`/rules/${key}`, "expected boolean")
      carpet[key] = value
    }
  }
  const gamerules: GameRules = { ...DEFAULT_GAME_RULES }
  if (root.gamerules !== undefined) {
    const rules = fields(root.gamerules, "/gamerules", [], [...GAME_RULES])
    if (rules.doTileDrops !== undefined) {
      if (typeof rules.doTileDrops !== "boolean") {
        schema("/gamerules/doTileDrops", "expected boolean")
      }
      gamerules.doTileDrops = rules.doTileDrops
    }
    if (rules.randomTickSpeed !== undefined) {
      gamerules.randomTickSpeed = intIn(
        rules.randomTickSpeed,
        "/gamerules/randomTickSpeed",
        0,
        4096,
      )
    }
  }
  const randomSamples =
    root.randomSamples === undefined ? 4 : intIn(root.randomSamples, "/randomSamples", 1, 16)
  const frameWorkLimit =
    root.frameWorkLimit === undefined
      ? FRAME_WORK_LIMIT
      : intIn(root.frameWorkLimit, "/frameWorkLimit", 1, 1_048_576)
  const lightLevel =
    root.lightLevel === undefined ? 15 : intIn(root.lightLevel, "/lightLevel", 0, 15)
  const offset: Pos =
    root.placementOffset === undefined
      ? [0, 0, 0]
      : triple(root.placementOffset, "/placementOffset")
  const b = fields(root.bounds, "/bounds", ["min", "max"])
  const min = add(triple(b.min, "/bounds/min"), offset)
  const max = add(triple(b.max, "/bounds/max"), offset)
  checkDomain(min, max)

  const actions = new Map<string, ActionDecl>()
  if (root.actions !== undefined) {
    if (!isRecord(root.actions)) schema("/actions", "expected object")
    for (const [id, raw] of Object.entries(root.actions)) {
      const p = `/actions/${id}`
      label(id, p, ACTION_ID)
      const a = fields(raw, p, ["type", "at"], ["half", "cutUnpress"])
      if (!isActionType(a.type)) schema(`${p}/type`, `expected one of ${ACTION_TYPES.join("|")}`)
      const decl: ActionDecl = {
        type: a.type,
        at: add(triple(a.at, `${p}/at`), offset),
      }
      if (a.half !== undefined) {
        if (decl.type !== "door") schema(`${p}/half`, "only doors take half")
        if (a.half !== "lower" && a.half !== "upper") schema(`${p}/half`, "expected lower|upper")
        decl.half = a.half
      }
      if (a.cutUnpress !== undefined) {
        if (decl.type !== "button") schema(`${p}/cutUnpress`, "only buttons take cutUnpress")
        if (a.cutUnpress !== true) schema(`${p}/cutUnpress`, "expected true")
        decl.cutUnpress = true
      }
      actions.set(id, decl)
    }
  }

  const inBounds = (value: unknown, pointer: string): Pos => {
    const pos = add(triple(value, pointer), offset)
    if (pos.some((c, axis) => c < min[axis] || c > max[axis])) {
      schema(pointer, "position outside bounds")
    }
    return pos
  }
  const bots = new Map<string, BotDecl>()
  if (root.bots !== undefined) {
    if (!isRecord(root.bots)) schema("/bots", "expected object")
    for (const [id, raw] of Object.entries(root.bots)) {
      const p = `/bots/${pointerKey(id)}`
      label(id, p, ACTION_ID)
      const bot = fields(raw, p, ["use", "place"], ["stage", "when", "delay"])
      const stage = bot.stage === undefined ? "entity" : bot.stage
      if (stage !== "entity" && stage !== "playerAction") {
        schema(`${p}/stage`, "expected entity|playerAction")
      }
      const use = parseBotUse(bot.use, `${p}/use`)
      const place = fields(bot.place, `${p}/place`, ["block", "at"])
      if (typeof place.block !== "string") schema(`${p}/place/block`, "expected string")
      if (!Array.isArray(place.at) || place.at.length === 0 || place.at.length > 64) {
        schema(`${p}/place/at`, "expected 1 to 64 positions")
      }
      const at = place.at.map((value, index) => inBounds(value, `${p}/place/at/${index}`))
      let when: BotCondition[] = []
      if (bot.when !== undefined) {
        if (!Array.isArray(bot.when) || bot.when.length === 0) {
          schema(`${p}/when`, "expected a non-empty array")
        }
        when = bot.when.map((value, index) => {
          const pointer = `${p}/when/${index}`
          const condition = fields(value, pointer, ["at", "props"])
          if (!isRecord(condition.props) || Object.keys(condition.props).length === 0) {
            schema(`${pointer}/props`, "expected a non-empty object")
          }
          const props = Object.entries(condition.props).map(([key, prop]) => {
            if (typeof prop !== "string") schema(`${pointer}/props/${key}`, "expected string")
            return [key, prop] as const
          })
          return { at: inBounds(condition.at, `${pointer}/at`), props }
        })
      }
      const delay = bot.delay === undefined ? 0 : intIn(bot.delay, `${p}/delay`, 0, 72_000)
      bots.set(id, { stage, use, block: place.block, at, when, delay })
    }
  }

  const base: SidecarBase = {
    bounds: { min, max },
    placementOffset: offset,
    carpet,
    gamerules,
    frameWorkLimit,
    lightLevel,
    actions,
    bots,
    source: root,
  }
  if (mode === "live") {
    const seed = root.seed === undefined ? 0 : intIn(root.seed, "/seed", 0, 2 ** 31 - 1)
    return { ...base, mode, seed }
  }

  const exploreFields =
    root.explore === undefined
      ? undefined
      : fields(root.explore, "/explore", [], ["actions", "enumerate", "seeds"])
  let random: RandomMode = { kind: "enumerate", samples: randomSamples }
  if (exploreFields?.enumerate !== undefined && exploreFields.enumerate !== true) {
    schema("/explore/enumerate", "expected true")
  }
  if (exploreFields?.seeds !== undefined) {
    if (exploreFields.enumerate !== undefined) {
      schema("/explore/seeds", "seeds and enumerate are mutually exclusive")
    }
    if (root.randomSamples !== undefined) {
      schema("/randomSamples", "randomSamples applies to enumerate only")
    }
    random = { kind: "seeds", seeds: intIn(exploreFields.seeds, "/explore/seeds", 1, 8) }
  }
  if (exploreFields && root.nodes !== undefined) {
    schema("/nodes", "nodes and explore are mutually exclusive")
  }
  if (options && !exploreFields && !options.fresh) {
    schema("/explore", "expected explore; use --fresh to regenerate a nodes sidecar")
  }
  const declared = exploreFields || options?.fresh ? undefined : root.nodes
  if (!exploreFields && !isRecord(root.nodes)) return schema("/nodes", "expected object")
  const defaultRoot = root.defaultRoot
  if (typeof defaultRoot !== "string") {
    throw new SimError("E_UNKNOWN_NODE", "defaultRoot names no node", { pointer: "/defaultRoot" })
  }
  const nodes = new Map<string, NodeDecl>()
  const explore =
    declared === undefined
      ? exploreActions(options?.actions ?? exploreFields?.actions, actions)
      : undefined
  if (explore) label(defaultRoot, "/defaultRoot", NODE_LABEL)
  for (const [name, raw] of Object.entries(declared ?? {})) {
    const p = `/nodes/${name}`
    label(name, p, NODE_LABEL)
    if (isRecord(raw) && "on" in raw) {
      const n = fields(raw, p, ["on"])
      if (!isRecord(n.on) || Object.keys(n.on).length === 0) {
        schema(`${p}/on`, "expected non-empty object")
      }
      const on = new Map<string, EdgeDecl>()
      for (const [actionId, e] of Object.entries(n.on)) {
        on.set(
          label(actionId, `${p}/on/${actionId}`, ACTION_ID),
          edge(e, `${p}/on/${actionId}`, true),
        )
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
  if (declared) {
    const node = nodes.get(defaultRoot)
    if (!node) {
      throw new SimError("E_UNKNOWN_NODE", "defaultRoot names no node", { pointer: "/defaultRoot" })
    }
    if (node.kind !== "root") schema("/defaultRoot", "default root must declare on")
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

  return { ...base, mode, random, defaultRoot, nodes, explore }
}

export function parseGraphSidecar(bytes: Uint8Array, options?: ExploreOptions): GraphSidecar {
  const sidecar = parseSidecar(bytes, options)
  if (sidecar.mode === "live") schema("/mode", "live mode has no branch graph")
  return sidecar
}

function parseBotUse(value: unknown, pointer: string): BotUse {
  if (value === "once" || value === "continuous") return { kind: value }
  const match = typeof value === "string" ? /^interval ([0-9]+)$/.exec(value) : null
  if (!match) schema(pointer, "expected once|continuous|interval <ticks>")
  return { kind: "interval", ticks: intIn(Number(match[1]), pointer, 1, 72_000) }
}

function exploreActions(value: unknown, actions: Map<string, ActionDecl>) {
  if (value === undefined) return [...actions.keys()].toSorted()
  if (!Array.isArray(value)) return schema("/explore/actions", "expected array")
  const selected = new Set<string>()
  for (const [i, entry] of value.entries()) {
    const pointer = `/explore/actions/${i}`
    const id = label(entry, pointer, ACTION_ID)
    if (!actions.has(id)) {
      throw new SimError("E_UNKNOWN_ACTION", `unknown action "${id}"`, { pointer })
    }
    selected.add(id)
  }
  return [...selected].toSorted()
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

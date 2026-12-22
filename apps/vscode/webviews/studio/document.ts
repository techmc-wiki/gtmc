import { parsePresentation, parseSidecar, parseStrictJson } from "@gtmc/microtiming/live"
import { ACTION_TYPES, type ActionType, isRecord, type Pos } from "@gtmc/microtiming/wire"

export type Config = Record<string, unknown>
export type Edit = (data: Config) => void
export type FileKind = "interaction" | "presentation"
export type Block = { pos: Pos; block: string }

export function message(error: unknown): string {
  const pointer = isRecord(error) && isRecord(error.details) && error.details.pointer
  const description = error instanceof Error ? error.message : String(error)
  return pointer ? `${pointer}: ${description}` : description
}

export function object(value: unknown): Config {
  if (!isRecord(value)) throw new Error("Expected an object. Check the JSON source.")
  return value
}

function collection(data: Config, key: string): Config {
  if (data[key] === undefined) data[key] = Object.create(null)
  return object(data[key])
}

export interface StudioDocument {
  data: Config
  warning?: string
}

// The engine's parsed forms apply placement offsets, supply defaults and drop source fields.
// Keep the original, duplicate-checked JSON as the editable document instead.
export function readDocument(kind: FileKind, text: string): StudioDocument {
  let warning: string | undefined
  try {
    const bytes = new TextEncoder().encode(text)
    if (kind === "interaction") return { data: parseSidecar(bytes).source }
    parsePresentation(bytes)
  } catch (error) {
    // A newer producer may have added properties. Report the engine diagnostic but leave
    // existing fields editable, including the siblings of a field we do not understand.
    if (!(error instanceof Error) || error.message !== "E_INTERACTION_SCHEMA: unknown field") {
      throw error
    }
    warning = message(error)
  }
  return { data: object(parseStrictJson(text)), warning }
}

export function editDocument(kind: FileKind, text: string, edit: Edit) {
  const draft = object(parseStrictJson(text))
  edit(draft)
  const indent = /\n([\t ]+)"/.exec(text)?.[1] ?? 2
  const formatted = JSON.stringify(
    draft,
    (_key, value: unknown) => {
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
      ) {
        throw new Error(
          "A number cannot be rewritten without losing precision. Edit the JSON source instead.",
        )
      }
      return value
    },
    indent,
  )
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const next =
    (eol === "\n" ? formatted : formatted.replaceAll("\n", eol)) + (text.endsWith("\n") ? eol : "")
  return { text: next, ...readDocument(kind, next) }
}

export function position(value: unknown): Pos {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isSafeInteger)) {
    throw new Error("Expected three integer coordinates.")
  }
  return [value[0], value[1], value[2]]
}

// Action targets are blueprint coordinates. Published outline and event anchors use
// simulation coordinates, i.e. the same placement offset as the simulation bounds.
export function simulationBlock(pick: Block, offset: Pos): Block {
  const [x, y, z] = pick.pos
  return { block: pick.block, pos: [x + offset[0], y + offset[1], z + offset[2]] }
}

export function actionType(block: string): ActionType | undefined {
  const id = block.split(":").at(-1)
  return ACTION_TYPES.find((type) => id === type || id?.endsWith(`_${type}`))
}

function rename(table: Config, oldId: string, id: string) {
  if (oldId === id || !Object.hasOwn(table, oldId)) return
  if (Object.hasOwn(table, id)) throw new Error(`“${id}” is already in use.`)
  table[id] = table[oldId]
  delete table[oldId]
}

export function putAction(data: Config, previous: string | undefined, id: string, action: Config) {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(id)) {
    throw new Error(
      "Start the action ID with a lowercase letter. Use up to 48 letters, digits or hyphens.",
    )
  }
  const actions = collection(data, "actions")
  if (previous === undefined) {
    if (Object.hasOwn(actions, id)) throw new Error(`Action “${id}” already exists.`)
    actions[id] = action
    return
  }
  const target = object(actions[previous])
  delete target.half
  delete target.cutUnpress
  Object.assign(target, action)
  if (id === previous) return
  rename(actions, previous, id)
  if (isRecord(data.explore) && Array.isArray(data.explore.actions)) {
    data.explore.actions = data.explore.actions.map((key) => (key === previous ? id : key))
  }
  if (isRecord(data.nodes)) {
    for (const node of Object.values(data.nodes)) {
      if (isRecord(node) && isRecord(node.on)) rename(node.on, previous, id)
    }
  }
}

export function removeAction(data: Config, id: string) {
  if (isRecord(data.nodes)) {
    for (const [label, node] of Object.entries(data.nodes)) {
      if (isRecord(node) && isRecord(node.on) && Object.hasOwn(node.on, id)) {
        throw new Error(`Remove the “${id}” transition from “${label}” first.`)
      }
    }
  }
  if (isRecord(data.explore) && Array.isArray(data.explore.actions)) {
    data.explore.actions = data.explore.actions.filter((key) => key !== id)
  }
  delete object(data.actions)[id]
}

export type Mode = "live" | "explore" | "manual"
export function modeOf(data: Config): Mode {
  return data.mode === "live" ? "live" : data.nodes === undefined ? "explore" : "manual"
}

export function incompatibleKeys(data: Config, mode: Mode) {
  const keys =
    mode === "live"
      ? ["nodes", "explore", "randomSamples"]
      : ["seed", mode === "explore" ? "nodes" : "explore"]
  return keys.filter((key) => Object.hasOwn(data, key))
}

export function setMode(data: Config, mode: Mode, root: string, firstAction: string) {
  for (const key of incompatibleKeys(data, mode)) delete data[key]
  if (mode === "live") {
    data.mode = "live"
    return
  }
  if (data.mode !== undefined) data.mode = "graph"
  data.defaultRoot = root
  if (mode === "explore") collection(data, "explore")
  else if (data.nodes === undefined) {
    if (!firstAction) throw new Error("Add an action before creating manual transitions.")
    const stop = root === "done" ? "end" : "done"
    data.nodes = { [root]: { on: { [firstAction]: { to: stop } } }, [stop]: { stop: true } }
  }
}

export type Transition = { from?: string; action: string; to: string; ticks?: number | "quiet" }
export type Policy = "on" | "next" | "stop"

function transitions(node: Config) {
  if (isRecord(node.on)) return Object.values(node.on)
  return node.next === undefined ? [] : [node.next]
}

export function putNode(
  data: Config,
  previous: string | undefined,
  name: string,
  policy: Policy,
  edges: Transition[],
) {
  if (!/^[a-z][a-z0-9.-]{0,127}$/.test(name)) {
    throw new Error(
      "Use a lowercase node name of up to 128 letters, digits, dots or hyphens, starting with a letter.",
    )
  }
  const nodes = object(data.nodes)
  if (name !== previous && Object.hasOwn(nodes, name)) {
    throw new Error(`Node “${name}” already exists.`)
  }
  const target = previous === undefined ? {} : object(nodes[previous])
  const on = isRecord(target.on) ? target.on : {}
  const next = target.next
  delete target.stop
  delete target.on
  delete target.next
  if (policy === "stop") target.stop = true
  else if (policy === "next") {
    const [edge] = edges
    target.next = { ...(isRecord(next) ? next : {}), to: edge.to, ticks: edge.ticks }
  } else {
    const actions: Config = Object.create(null)
    for (const { from, action, to, ticks } of edges) {
      if (Object.hasOwn(actions, action)) {
        throw new Error(`Only one transition can use “${action}”.`)
      }
      const old = from === undefined ? {} : object(on[from])
      actions[action] = { ...old, to, ticks }
    }
    target.on = actions
  }
  nodes[name] = target
  if (previous === undefined || name === previous) return
  delete nodes[previous]
  if (data.defaultRoot === previous) data.defaultRoot = name
  for (const node of Object.values(nodes)) {
    for (const edge of transitions(object(node))) {
      if (isRecord(edge) && edge.to === previous) edge.to = name
    }
  }
}

export function removeNode(data: Config, name: string) {
  const nodes = object(data.nodes)
  if (name === data.defaultRoot) throw new Error("Choose another starting node first.")
  for (const [label, value] of Object.entries(nodes)) {
    if (
      label !== name &&
      transitions(object(value)).some((edge) => isRecord(edge) && edge.to === name)
    ) {
      throw new Error(`Change the incoming transition from “${label}” first.`)
    }
  }
  delete nodes[name]
}

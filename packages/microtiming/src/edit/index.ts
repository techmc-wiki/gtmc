// Text-to-text edits of `.interaction.json`, shared by browser editors. Keep this entry free of
// `../import/sidecar` and `../rules`, which carry megabytes of game data.

import { parseStrictJson } from "../import/strict-json"
import { ACTION_ID, type ActionType, type DoorHalf, isRecord, type Pos } from "../wire/types"

export type Config = Record<string, unknown>

export type EditProblem =
  | { code: "notObject" | "unsafeNumber" | "noFirstAction" }
  | { code: "invalidActionId" | "actionExists"; id: string }
  | { code: "actionInUse"; id: string; node: string }

/** A refused edit. Callers word `problem` for their users; `message` is only its code. */
export class EditError extends Error {
  constructor(readonly problem: EditProblem) {
    super(problem.code)
  }
}

function object(value: unknown): Config {
  if (!isRecord(value)) throw new EditError({ code: "notObject" })
  return value
}

function collection(draft: Config, key: string): Config {
  if (draft[key] === undefined) draft[key] = Object.create(null)
  return object(draft[key])
}

export function readConfig(text: string): Config {
  return object(parseStrictJson(text))
}

/**
 * Applies `edit` and keeps the file's indentation, line endings and trailing newline. Returns
 * `text` itself when `edit` changes nothing.
 */
export function editConfig(text: string, edit: (draft: Config) => void): string {
  const draft = readConfig(text)
  const before = JSON.stringify(draft)
  edit(draft)
  const indent = /\n([\t ]+)"/.exec(text)?.[1] ?? 2
  const formatted = JSON.stringify(
    draft,
    (_key, value: unknown) => {
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
      ) {
        throw new EditError({ code: "unsafeNumber" })
      }
      return value
    },
    indent,
  )
  if (JSON.stringify(draft) === before) return text
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  return (
    (eol === "\n" ? formatted : formatted.replaceAll("\n", eol)) + (text.endsWith("\n") ? eol : "")
  )
}

export type ActionFields = { at: Pos } & (
  | { type: "button"; cutUnpress?: true }
  | { type: "door"; half?: DoorHalf }
  | { type: Exclude<ActionType, "button" | "door"> }
)

function checkActionId(id: string) {
  if (!ACTION_ID.test(id)) throw new EditError({ code: "invalidActionId", id })
}

function branchingNodes(draft: Config) {
  if (!isRecord(draft.nodes)) return []
  return Object.entries(draft.nodes).flatMap(([name, node]) =>
    isRecord(node) && isRecord(node.on) ? [{ name, node, on: node.on }] : [],
  )
}

function checkUnused(draft: Config, id: string) {
  const user = branchingNodes(draft).find(({ on }) => Object.hasOwn(on, id))
  if (user) throw new EditError({ code: "actionInUse", id, node: user.name })
}

function renameKey(table: Config, previous: string, id: string): Config {
  const renamed: Config = Object.create(null)
  for (const [key, value] of Object.entries(table)) renamed[key === previous ? id : key] = value
  return renamed
}

export function addAction(draft: Config, id: string, action: ActionFields): void {
  checkActionId(id)
  const actions = collection(draft, "actions")
  if (Object.hasOwn(actions, id)) throw new EditError({ code: "actionExists", id })
  actions[id] = action
}

/** `init` reports a door at its lower half. A declaration may target either block. */
export function addFoundActions(
  draft: Config,
  found: readonly { type: ActionType; at: Pos }[],
): number {
  if (!found.length) return 0
  const actions = collection(draft, "actions")
  const declared = new Set<string>()
  for (const action of Object.values(actions)) {
    if (
      !isRecord(action) ||
      typeof action.type !== "string" ||
      !Array.isArray(action.at) ||
      action.at.length !== 3 ||
      !action.at.every(Number.isInteger)
    ) {
      continue
    }
    declared.add(`${action.type}:${action.at.join(",")}`)
  }
  const next = new Map<ActionType, number>()
  let added = 0
  for (const { type, at } of found) {
    const key = `${type}:${at.join(",")}`
    if (declared.has(key)) continue
    if (type === "door" && declared.has(`door:${at[0]},${at[1] + 1},${at[2]}`)) continue
    const prefix = type.replaceAll("_", "-")
    let number = next.get(type) ?? 1
    while (Object.hasOwn(actions, `${prefix}-${number}`)) number++
    actions[`${prefix}-${number}`] = { type, at }
    next.set(type, number + 1)
    declared.add(key)
    added++
  }
  return added
}

export function updateAction(
  draft: Config,
  previous: string,
  id: string,
  action: ActionFields,
): void {
  checkActionId(id)
  const actions = object(draft.actions)
  const target = object(actions[previous])
  delete target.half
  delete target.cutUnpress
  Object.assign(target, action)
  if (id === previous) return
  if (Object.hasOwn(actions, id)) throw new EditError({ code: "actionExists", id })
  checkUnused(draft, id)
  draft.actions = renameKey(actions, previous, id)
  if (isRecord(draft.explore) && Array.isArray(draft.explore.actions)) {
    draft.explore.actions = draft.explore.actions.map((key) => (key === previous ? id : key))
  }
  for (const { node, on } of branchingNodes(draft)) node.on = renameKey(on, previous, id)
}

/** The nodes that a manual flow can arrive at. */
function reachableNodes(draft: Config): Set<string> {
  const reached = new Set<string>()
  if (!isRecord(draft.nodes)) return reached
  const queue: unknown[] = [draft.defaultRoot]
  for (const name of queue) {
    if (typeof name !== "string" || reached.has(name) || !Object.hasOwn(draft.nodes, name)) continue
    reached.add(name)
    const node = draft.nodes[name]
    if (!isRecord(node)) continue
    for (const edge of [node.next, ...(isRecord(node.on) ? Object.values(node.on) : [])]) {
      if (isRecord(edge)) queue.push(edge.to)
    }
  }
  return reached
}

/**
 * Removes an action, every transition it triggers and the nodes that only those transitions lead
 * to. A node left without transitions stops there. Without one at the starting node no other node
 * is reachable, so the file goes back to exploring.
 */
export function removeAction(draft: Config, id: string): void {
  const before = reachableNodes(draft)
  if (isRecord(draft.explore) && Array.isArray(draft.explore.actions)) {
    draft.explore.actions = draft.explore.actions.filter((key) => key !== id)
  }
  delete object(draft.actions)[id]
  for (const { name, node, on } of branchingNodes(draft)) {
    if (!Object.hasOwn(on, id)) continue
    delete on[id]
    if (Object.keys(on).length) continue
    if (name === draft.defaultRoot) {
      setMode(draft, { mode: "explore", root: name })
      return
    }
    delete node.on
    node.stop = true
  }
  if (!isRecord(draft.nodes)) return
  const after = reachableNodes(draft)
  for (const name of before) if (!after.has(name)) delete draft.nodes[name]
}

export type Mode = "live" | "explore" | "manual"
export type ModeTarget =
  | { mode: "live" }
  | { mode: "explore"; root: string }
  | { mode: "manual"; root: string; firstAction?: string }

export function modeOf(config: Config): Mode {
  return config.mode === "live" ? "live" : config.nodes === undefined ? "explore" : "manual"
}

/** The keys that `setMode` removes when switching to `mode`. */
export function incompatibleKeys(config: Config, mode: Mode): string[] {
  const keys =
    mode === "live"
      ? ["nodes", "explore", "randomSamples"]
      : ["seed", mode === "explore" ? "nodes" : "explore"]
  return keys.filter((key) => Object.hasOwn(config, key))
}

export function setMode(draft: Config, target: ModeTarget): void {
  for (const key of incompatibleKeys(draft, target.mode)) delete draft[key]
  if (target.mode === "live") {
    draft.mode = "live"
    return
  }
  if (draft.mode !== undefined) draft.mode = "graph"
  draft.defaultRoot = target.root
  if (target.mode === "explore") collection(draft, "explore")
  else if (draft.nodes === undefined) {
    const { root, firstAction } = target
    if (!firstAction) throw new EditError({ code: "noFirstAction" })
    const stop = root === "done" ? "end" : "done"
    draft.nodes = { [root]: { on: { [firstAction]: { to: stop } } }, [stop]: { stop: true } }
  }
}

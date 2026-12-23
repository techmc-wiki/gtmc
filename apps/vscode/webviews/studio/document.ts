import {
  type Config,
  editConfig,
  EditError,
  type EditProblem,
  readConfig,
} from "@gtmc/microtiming/edit"
import { parsePresentation, parseSidecar } from "@gtmc/microtiming/live"
import {
  ACTION_TYPES,
  type ActionType,
  isActionType,
  isRecord,
  type Pos,
} from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import type { Box, Mark, Picture } from "./picture"

export type { Config }
export type Edit = (data: Config) => void
export type FileKind = "interaction" | "presentation"

export const typeNames: Record<ActionType, string> = {
  button: l10n.t("Button"),
  lever: l10n.t("Lever"),
  note_block: l10n.t("Note block"),
  door: l10n.t("Door"),
  fence_gate: l10n.t("Fence gate"),
  trapdoor: l10n.t("Trapdoor"),
}

function describe(problem: EditProblem): string {
  switch (problem.code) {
    case "notObject":
      return l10n.t("Expected an object. Check the JSON source.")
    case "unsafeNumber":
      return l10n.t(
        "A number cannot be rewritten without losing precision. Edit the JSON source instead.",
      )
    case "noFirstAction":
      return l10n.t("Add an action before choosing Manual.")
    case "invalidActionId":
      return l10n.t(
        "Start the action name with a lowercase letter. Use up to 48 lowercase letters, digits or hyphens.",
      )
    case "actionExists":
      return l10n.t("Action “{0}” already exists.", problem.id)
    case "actionInUse":
      return l10n.t(
        "The state “{1}” still waits for a click on “{0}”. Remove that click first.",
        problem.id,
        problem.node,
      )
  }
}

export function message(error: unknown): string {
  if (error instanceof EditError) return describe(error.problem)
  const pointer = isRecord(error) && isRecord(error.details) && error.details.pointer
  const description = error instanceof Error ? error.message : String(error)
  return pointer ? `${pointer}: ${description}` : description
}

export function object(value: unknown): Config {
  if (!isRecord(value)) throw new EditError({ code: "notObject" })
  return value
}

export interface StudioDocument {
  data: Config
  warning?: string
}

/** The error of the engine's parser, or undefined when it accepts the file. */
function rejection(kind: FileKind, text: string): unknown {
  const bytes = new TextEncoder().encode(text)
  try {
    if (kind === "interaction") parseSidecar(bytes)
    else parsePresentation(bytes)
  } catch (error) {
    return error
  }
}

// The engine's parsed forms apply placement offsets, supply defaults and drop source fields.
// Keep the original, duplicate-checked JSON as the editable document instead.
export function readDocument(kind: FileKind, text: string): StudioDocument {
  const data = readConfig(text)
  const error = rejection(kind, text)
  return error === undefined ? { data } : { data, warning: message(error) }
}

/** A valid file must stay valid. An invalid one may change freely, to be repaired in steps. */
export function replaceDocument(
  kind: FileKind,
  text: string,
  next: string,
): StudioDocument & { text: string } {
  const data = readConfig(next)
  const error = rejection(kind, next)
  if (error === undefined) return { text: next, data }
  if (rejection(kind, text) === undefined) throw error
  return { text: next, data, warning: message(error) }
}

export function editDocument(
  kind: FileKind,
  text: string,
  edit: Edit,
): StudioDocument & { text: string } {
  return replaceDocument(kind, text, editConfig(text, edit))
}

export const isNumber = (value: unknown): value is number => typeof value === "number"
export const isText = (value: unknown): value is string => typeof value === "string"

export function isPosition(value: unknown): value is Pos {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isSafeInteger)
}

type Guard<T> = (value: unknown) => value is T

/** Reads a malformed value as a missing one, so `??` supplies the default for both. */
export function readAs<T>(is: Guard<T>, value: unknown): T | undefined {
  return is(value) ? value : undefined
}

/** `readAs` for objects whose fields are read next. */
export function record(value: unknown): Config {
  return isRecord(value) ? value : {}
}

/** Compares parsed JSON. Key order counts, because the panel lists entries in file order. */
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// Parsed objects have no prototype, so interpolating one into a string throws.
export function fault(label: string, value: unknown): string {
  return value === undefined
    ? l10n.t("{0} missing", label)
    : l10n.t("{0} invalid: {1}", label, JSON.stringify(value))
}

export function shown<T>(
  label: string,
  value: unknown,
  is: Guard<T>,
  format: (value: T) => string = String,
): string {
  return is(value) ? format(value) : fault(label, value)
}

export function shownPosition(label: string, value: unknown): string {
  return shown(label, value, isPosition, (pos) => pos.join(", "))
}

export function shownTicks(value: unknown): string {
  return shown(l10n.t("Duration"), value, isNumber, (ticks) => `${ticks} gt`)
}

/** Faults of optional values, which rows of valid files do not mention. */
export function faults(
  values: [label: string, value: unknown, is: (value: unknown) => boolean][],
): string[] {
  return values.flatMap(([label, value, is]) =>
    value === undefined || is(value) ? [] : [fault(label, value)],
  )
}

export function fixInSource(key: string, expected: "a list" | "an object"): string {
  return expected === "a list"
    ? l10n.t("“{0}” must be a list. Fix it in the JSON source.", key)
    : l10n.t("“{0}” must be an object. Fix it in the JSON source.", key)
}

export function translate([x, y, z]: Pos, [dx, dy, dz]: Pos): Pos {
  return [x + dx, y + dy, z + dz]
}

/**
 * The picture in the coordinates of a presentation. Its positions are those of the simulation,
 * which include the placement offset. The interaction file and the picture leave it out.
 */
export function simulationPicture(picture: Picture, offset: Pos): Picture {
  const [x, y, z] = offset
  const enter = (pos: Pos) => translate(pos, offset)
  const leave = (pos: Pos) => translate(pos, [-x, -y, -z])
  return {
    bounds: { min: enter(picture.bounds.min), max: enter(picture.bounds.max) },
    frame: (box) => picture.frame(box && { min: leave(box.min), max: leave(box.max) }),
    mark: (marks) => picture.mark(marks.map((mark) => ({ ...mark, pos: leave(mark.pos) }))),
    select: (pos) => picture.select(leave(pos)),
    pick: ({ prompt, reject, done, cancel }) =>
      picture.pick({
        prompt,
        reject: (pos) => reject(enter(pos)),
        done: (pos) => done(enter(pos)),
        cancel,
      }),
    watchTurn: picture.watchTurn,
    name: (pos) => picture.name(leave(pos)),
    target(pos) {
      const found = picture.target(leave(pos))
      return typeof found === "string" ? found : { ...found, at: enter(found.at) }
    },
  }
}

/** The box between two corners given in any order. */
export function boxBetween([ax, ay, az]: Pos, [bx, by, bz]: Pos): Box {
  return {
    min: [Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz)],
    max: [Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz)],
  }
}

export function actionType(block: string): ActionType | undefined {
  const id = block.split(":").at(-1)
  return ACTION_TYPES.find((type) => id === type || id?.endsWith(`_${type}`))
}

/** A readable name for a block ID such as `minecraft:oak_door`. */
export function blockName(block: string): string {
  const id = block.slice(block.indexOf(":") + 1)
  if (isActionType(id)) return typeNames[id]
  const words = id.replaceAll("_", " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** An interactive block in the coordinates of the interaction file. A door is its lower half. */
export interface ActionTarget {
  type: ActionType
  at: Pos
}

/**
 * The ID of the action already declared on a block, other than `except`. A file may name either
 * half of a door.
 */
export function actionOn(
  data: Config,
  { type, at: [x, y, z] }: ActionTarget,
  except?: string,
): string | undefined {
  return Object.entries(record(data.actions)).find(([id, action]) => {
    const { at } = record(action)
    if (id === except || !isPosition(at) || at[0] !== x || at[2] !== z) return false
    return at[1] === y || (type === "door" && at[1] === y + 1)
  })?.[0]
}

/** The action an open form edits. `previous` is its ID in the file, absent for a new action. */
export interface OpenAction {
  id: string
  previous?: string
  at: unknown
}

/** The names to show in the picture, with the open action where its form puts it. */
export function actionMarks(data: Config, open?: OpenAction): Mark[] {
  const marks: Mark[] = []
  const add = (label: string, pos: unknown, active: boolean) => {
    if (isPosition(pos)) marks.push({ pos, label, active })
  }
  const actions = record(data.actions)
  for (const [id, action] of Object.entries(actions)) {
    if (id === open?.previous) add(id, open.at, true)
    else add(id, record(action).at, false)
  }
  if (open && (open.previous === undefined || !Object.hasOwn(actions, open.previous))) {
    add(open.id, open.at, true)
  }
  return marks
}

/** The next free ID for an action type, named as `gtmc-sim init` names them. */
export function freeActionId(data: Config, type: ActionType): string {
  const prefix = type.replaceAll("_", "-")
  const actions = record(data.actions)
  let count = 1
  while (Object.hasOwn(actions, `${prefix}-${count}`)) count++
  return `${prefix}-${count}`
}

export type Transition = { from?: string; action: string; to: string; ticks?: number | "quiet" }
export type Policy = "on" | "next" | "stop"

function transitions(value: unknown): Config[] {
  const node = record(value)
  return [...Object.values(record(node.on)), node.next].filter(isRecord)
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
      l10n.t(
        "Start the state name with a lowercase letter. Use up to 128 lowercase letters, digits, dots or hyphens.",
      ),
    )
  }
  if (data.nodes === undefined) data.nodes = Object.create(null)
  const nodes = object(data.nodes)
  if (name !== previous && Object.hasOwn(nodes, name)) {
    throw new Error(l10n.t("State “{0}” already exists.", name))
  }
  const target = previous === undefined ? {} : object(nodes[previous])
  const on = record(target.on)
  const next = record(target.next)
  delete target.stop
  delete target.on
  delete target.next
  if (policy === "stop") target.stop = true
  else if (policy === "next") {
    const [edge] = edges
    target.next = { ...next, to: edge.to, ticks: edge.ticks }
  } else {
    const actions: Config = Object.create(null)
    for (const { from, action, to, ticks } of edges) {
      if (Object.hasOwn(actions, action)) {
        throw new Error(l10n.t("“{0}” can only be clicked once in a state.", action))
      }
      const old = from === undefined ? {} : record(on[from])
      actions[action] = { ...old, to, ticks }
    }
    target.on = actions
  }
  nodes[name] = target
  if (previous === undefined || name === previous) return
  delete nodes[previous]
  if (data.defaultRoot === previous) data.defaultRoot = name
  for (const node of Object.values(nodes)) {
    for (const edge of transitions(node)) {
      if (edge.to === previous) edge.to = name
    }
  }
}

export function removeNode(data: Config, name: string) {
  const nodes = object(data.nodes)
  if (name === data.defaultRoot) throw new Error(l10n.t("Choose another starting state first."))
  for (const [label, value] of Object.entries(nodes)) {
    if (label !== name && transitions(value).some((edge) => edge.to === name)) {
      throw new Error(l10n.t("The state “{0}” still leads here. Change that first.", label))
    }
  }
  delete nodes[name]
}

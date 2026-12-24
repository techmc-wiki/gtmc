import type { Config } from "@gtmc/microtiming/edit"
import type { SimFailure } from "@gtmc/microtiming/runtime"
import {
  type ActionType,
  type Change,
  comparePos,
  type DoorHalf,
  isActionType,
  isRecord,
  type Pos,
} from "@gtmc/microtiming/wire"

import {
  clickableAt,
  type ClickableBlock,
  isPosition,
  type Panel,
  panelOf,
  type Range,
  rangeBetween,
  sameJson,
} from "@/lib/microtiming/editor-config"
import type { PlaygroundDocument, PlaygroundProblem } from "@/lib/microtiming/playground"
import { playgroundAdvice } from "@/lib/microtiming/playground-advice"

// Problems

/** Why the simulator refuses something. */
export interface Reason {
  /** Under `editor.reasons` in the messages, where not every key has a text. */
  key: string
  /** The simulator's own words. */
  message: string
}

export type PlacedProblem =
  /** A panel has the failing field. */
  | { kind: "field"; panel: Panel; pointer: string; reason: Reason }
  /** Only the file itself can be corrected. */
  | { kind: "file"; pointer: string; reason: Reason }
  /** Not about one field. */
  | { kind: "report"; problem: PlaygroundProblem }

const REASON_OF_CODE: Partial<Record<SimFailure["code"], string>> = {
  E_ACTION_OUTSIDE: "outside",
  E_UNKNOWN_ACTION: "unknownAction",
  E_UNKNOWN_NODE: "unknownNode",
  E_RANDOM_NEEDS_EXPLORE: "needsExplore",
  E_IMPORT_COORDINATE: "coordinate",
  E_IMPORT_INPUT_LIMIT: "size",
  // Without a panel's field these two are not about the interaction file.
  E_UNSUPPORTED_MECHANISM: "cannotPlace",
  E_IMPORT_FORMAT: "blockState",
}

const REASON_OF_MESSAGE: Record<string, string> = {
  "unknown field": "unknownField",
  "missing field": "missingField",
  "position outside bounds": "outside",
  "default root has no usable actions": "noUsableActions",
}

function reasonOf({ code, message, details }: SimFailure): Reason {
  const known = Object.hasOwn(REASON_OF_MESSAGE, message) ? REASON_OF_MESSAGE[message] : undefined
  const target = code === "E_ACTION_TARGET" ? String(details.reason) : undefined
  const state = /^invalid block (?:state|property) /.test(message) ? "blockState" : undefined
  return { key: REASON_OF_CODE[code] ?? target ?? known ?? state ?? "other", message }
}

/** Pairs a problem with the panel that can correct it, out of the panels the page has. */
export function placeProblem(
  problem: PlaygroundProblem,
  config: Config,
  panels: readonly Panel[],
): PlacedProblem {
  if (typeof problem === "string") return { kind: "report", problem }
  const { pointer } = problem.details
  if (typeof pointer !== "string" || !pointer) return { kind: "report", problem }
  const reason = reasonOf(problem)
  const panel = panelOf(pointer)
  if (panel && panels.includes(panel)) return { kind: "field", panel, pointer, reason }
  // Automatic reports states of its own making as nodes, which no file can correct.
  const inFile = !pointer.startsWith("/nodes") || config.nodes !== undefined
  return inFile && playgroundAdvice(problem) === "invalid"
    ? { kind: "file", pointer, reason }
    : { kind: "report", problem }
}

/** Every current problem once. Checking and running often fail for the same reason. */
export function problemsOf({
  check,
  run,
  discovery,
}: Pick<PlaygroundDocument, "check" | "run" | "discovery">): PlaygroundProblem[] {
  const problems = [check, run, discovery].flatMap((step) =>
    step.status === "failed" ? [step.problem] : [],
  )
  return problems.filter(
    (problem, index) => problems.findIndex((other) => sameJson(other, problem)) === index,
  )
}

/** Where the JSON parser stopped, both counted from 1. */
export function placeInFile(
  text: string,
  problem: PlaygroundProblem,
): { line: number; column: number } | undefined {
  const at = typeof problem === "string" ? null : / at offset (\d+)$/.exec(problem.message)
  if (!at) return undefined
  const lines = text.slice(0, Number(at[1])).split(/\r\n|\r|\n/)
  return { line: lines.length, column: lines.at(-1)!.length + 1 }
}

// Picture

export interface BotMark {
  /** A bot of the file, or a place of the bot in the open form. */
  kind: "bot" | "place"
  number: number
  at: Pos
}

export interface StageMarks {
  actions: { action: string; type: ActionType; at: Pos; half?: DoorHalf }[]
  /** Numbered as in the file, where a malformed one still counts. */
  bots: BotMark[]
  bounds: Range | null
}

/** What the picture marks. Malformed entries are left out. */
export function stageMarks(config: Config | null, blocks: readonly ClickableBlock[]): StageMarks {
  const actions: StageMarks["actions"] = []
  for (const [action, entry] of Object.entries(isRecord(config?.actions) ? config.actions : {})) {
    if (!isRecord(entry) || !isActionType(entry.type) || !isPosition(entry.at)) continue
    const { type, at, half } = entry
    if (type !== "door") actions.push({ action, type, at })
    else {
      // The picture draws a door from its lower half, but a file may name the upper one.
      const lower = clickableAt(blocks, at)?.at ?? at
      if (half === "lower" || half === "upper") actions.push({ action, type, at: lower, half })
      else actions.push({ action, type, at: lower })
    }
  }
  const list = Object.values(isRecord(config?.bots) ? config.bots : {})
  const bots = list.flatMap((bot, index): BotMark[] => {
    const place = isRecord(bot) && isRecord(bot.place) ? bot.place.at : undefined
    const at = Array.isArray(place) ? place.find(isPosition) : undefined
    return at ? [{ kind: "bot", number: index + 1, at }] : []
  })
  const { min, max } = isRecord(config?.bounds) ? config.bounds : {}
  return {
    actions,
    bots,
    bounds: isPosition(min) && isPosition(max) ? rangeBetween(min, max) : null,
  }
}

/** The marks while a form edits the places of one bot, numbered in the order it tries them. */
export function withPlaces(
  bots: StageMarks["bots"],
  config: Config,
  { id, at }: { id?: string; at: readonly Pos[] },
): BotMark[] {
  const edited = id === undefined ? 0 : Object.keys(config.bots ?? {}).indexOf(id) + 1
  return [
    ...bots.filter(({ number }) => number !== edited),
    ...at.map((position, index) => ({ kind: "place" as const, number: index + 1, at: position })),
  ]
}

/** The simulator refuses to build a flow that has nothing to click. */
export function needsAction({ mode, actions }: Config): boolean {
  return mode !== "live" && isRecord(actions) && !Object.keys(actions).length
}

/** The state of the block at a position, out of cells in (x, y, z) order. */
export function stateAt(cells: readonly Change[], at: Pos): string | undefined {
  let low = 0
  let high = cells.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (comparePos(cells[middle]!.pos, at) < 0) low = middle + 1
    else high = middle
  }
  const cell = cells[low]
  return cell && comparePos(cell.pos, at) === 0 ? (cell.state ?? undefined) : undefined
}

// Keyboard

/** The step a key press asks for: Ctrl/Cmd+Z, and Ctrl+Y or Shift+Ctrl/Cmd+Z. */
export function historyKey({
  key,
  ctrlKey,
  metaKey,
  shiftKey,
  altKey,
}: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">):
  | "undo"
  | "redo"
  | null {
  if (altKey || !(ctrlKey || metaKey)) return null
  const letter = key.toLowerCase()
  if (letter === "z") return shiftKey ? "redo" : "undo"
  return letter === "y" && ctrlKey && !shiftKey ? "redo" : null
}

import { type DoorHalf, isRecord } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { type Config, object, record, same } from "./document"

export type Track = "intro" | "cues" | { branch: string; half?: DoorHalf }
export type CueType = "camera" | "text" | "outline"

export function cueTypes(track?: Track): CueType[] {
  return track === "intro" ? ["camera", "text"] : ["camera", "text", "outline"]
}

/** The kind of a cue, or undefined unless it is an object whose only body suits the track. */
export function cueType(track: Track, value: unknown): CueType | undefined {
  const cue = record(value)
  const bodies = cueTypes().filter((type) => cue[type] !== undefined)
  return bodies.length === 1 && cueTypes(track).includes(bodies[0]) ? bodies[0] : undefined
}

function cueList(owner: Config, key: string): unknown[] {
  if (owner[key] === undefined) owner[key] = []
  const cues = owner[key]
  if (!Array.isArray(cues)) throw new Error(l10n.t("Expected a list of {0} entries.", key))
  return cues
}

function entries(data: Config, track: Track): unknown[] {
  if (typeof track === "string") return cueList(data, track)
  const { branch, half } = track
  if (!branch) throw new Error(l10n.t("Enter a branch key."))
  if (data.branches === undefined) data.branches = Object.create(null)
  const branches = object(data.branches)
  if (!Object.hasOwn(branches, branch)) branches[branch] = half ? {} : []
  const target = branches[branch]
  if (Array.isArray(target)) {
    if (!half) return target
  } else {
    const halves = object(target)
    if (half) return cueList(halves, half)
  }
  throw new Error(
    l10n.t("A branch can have cues for both door halves together or for single halves, not both."),
  )
}

export function putCue(data: Config, track: Track, index: number | undefined, cue: Config) {
  const list = entries(data, track)
  if (index === undefined) {
    list.push(cue)
    return
  }
  const previous = object(list[index])
  const before = cueType(track, previous)
  const after = cueType(track, cue)
  if (!before || !after) {
    throw new Error(l10n.t("Unrecognized presentation cue. Use the JSON source to edit it."))
  }
  const body = object(cue[after])
  if (before !== after) delete previous[before]
  // Values are replaced in place. Another order of the keys would rewrite an unchanged file.
  if (after === "outline" && body.color === undefined && isRecord(previous.outline)) {
    delete previous.outline.color
  }
  previous[after] = { ...record(previous[after]), ...body }
  if (cue.ticks === undefined) delete previous.ticks
  else previous.ticks = cue.ticks
  if (isRecord(cue.at)) {
    const at = record(previous.at)
    for (const key of ["event", "gameTick", "block", "nth", "pos"]) {
      if (cue.at[key] === undefined) delete at[key]
    }
    previous.at = Object.assign(at, cue.at)
  }
}

/** The cues of a track, without creating it. */
export function trackCues(data: Config, track: Track): unknown[] {
  let cues: unknown
  if (typeof track === "string") cues = data[track]
  else {
    const branch = record(data.branches)[track.branch]
    cues = track.half ? record(branch)[track.half] : branch
  }
  return Array.isArray(cues) ? cues : []
}

/** Where the cue that was at `index` is now, or undefined when that is not certain. */
export function findCue(cues: unknown[], index: number, cue: Config): number | undefined {
  if (same(cues[index], cue)) return index
  const matches = cues.flatMap((value, at) => (same(value, cue) ? [at] : []))
  return matches.length === 1 ? matches[0] : undefined
}

/** Saves an edit of `original`, or puts it at that position or the end if the cue is gone. */
export function saveCue(data: Config, track: Track, index: number, original: Config, cue: Config) {
  const list = entries(data, track)
  let at = findCue(list, index, original)
  if (at === undefined) {
    at = Math.min(index, list.length)
    // Edit a copy of the original, so that nothing of another cue is merged into it.
    list[at] = structuredClone(original)
  }
  putCue(data, track, at, cue)
}

export function removeCue(data: Config, track: Track, index: number) {
  const list = entries(data, track)
  list.splice(index, 1)
  if (list.length || typeof track === "string") return
  const branches = object(data.branches)
  if (track.half) {
    const halves = object(branches[track.branch])
    delete halves[track.half]
    if (Object.keys(halves).length) return
  }
  delete branches[track.branch]
}

export function moveCue(data: Config, track: Track, index: number, direction: -1 | 1) {
  const list = entries(data, track)
  const next = index + direction
  if (next < 0 || next >= list.length) {
    throw new Error(l10n.t("This cue cannot move any further."))
  }
  const current = list[index]
  list[index] = list[next]
  list[next] = current
}

/** A step of the flow, which the presentation file calls a branch and names by `key`. */
export interface Branch {
  key: string
  state: string
  /** The clicked action, or undefined where the state continues by itself. */
  action?: string
  /** Whether cues can tell which half of a door was clicked. */
  halves: boolean
}

export function branchesOf(data: Config): Branch[] {
  const actions = record(data.actions)
  function click(state: string, action: string): Branch {
    const { type, half } = record(actions[action])
    const halves = type === "door" && half === undefined
    return { key: `${state}.${action}`, state, action, halves }
  }
  if (!isRecord(data.nodes)) {
    const chosen = record(data.explore).actions
    const ids: unknown[] = Array.isArray(chosen) ? chosen : Object.keys(actions)
    return ids.map((id) => click(String(data.defaultRoot), String(id)))
  }
  return Object.entries(data.nodes).flatMap(([state, node]) => {
    const { next, on } = record(node)
    const clicks = Object.keys(record(on)).map((action) => click(state, action))
    return next === undefined ? clicks : [{ key: state, state, halves: false }, ...clicks]
  })
}

export function branchLabel({ state, action }: Branch): string {
  return action === undefined
    ? l10n.t("{0} · Continues by itself", state)
    : l10n.t("{0} · Click {1}", state, action)
}

const colorNames: Record<string, string> = {
  black: l10n.t("Black"),
  red: l10n.t("Red"),
  green: l10n.t("Green"),
  blue: l10n.t("Blue"),
}

export function colorLabel(color: string): string {
  if (Object.hasOwn(colorNames, color)) return colorNames[color]
  // The player also knows these. It draws every other name in white.
  return ["white", "slow", "medium", "fast", "input", "output"].includes(color)
    ? color
    : l10n.t("{0} (shows as white)", color)
}

/** The colours to offer. `current` stays among them, so that editing a cue cannot change it. */
export function colorOptions(current: string): [color: string, label: string][] {
  const options: [string, string][] = [["", l10n.t("Default")], ...Object.entries(colorNames)]
  if (options.every(([color]) => color !== current)) options.push([current, colorLabel(current)])
  return options
}

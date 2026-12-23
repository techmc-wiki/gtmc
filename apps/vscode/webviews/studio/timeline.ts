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
    l10n.t("A branch can target either the whole track or individual door halves, not both."),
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
  if (after === "outline" && isRecord(previous.outline)) delete previous.outline.color
  previous[after] = { ...record(previous[after]), ...body }
  if (cue.ticks === undefined) delete previous.ticks
  else previous.ticks = cue.ticks
  if (isRecord(cue.at)) {
    const at = record(previous.at)
    for (const key of ["event", "gameTick", "block", "nth", "pos"]) delete at[key]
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
    throw new Error(l10n.t("Cannot move a cue beyond this track."))
  }
  const current = list[index]
  list[index] = list[next]
  list[next] = current
}

/** Manual edges use the source label plus action ID. An automatic edge uses only its label. */
export function branchNames(data: Config): string[] {
  if (!isRecord(data.nodes)) {
    const actions =
      isRecord(data.explore) && Array.isArray(data.explore.actions)
        ? data.explore.actions
        : Object.keys(object(data.actions ?? {}))
    return actions.map((key) => `${data.defaultRoot}.${key}`)
  }
  const names: string[] = []
  for (const [label, raw] of Object.entries(data.nodes)) {
    const node = object(raw)
    if (node.next) names.push(label)
    if (isRecord(node.on)) {
      for (const action of Object.keys(node.on)) names.push(`${label}.${action}`)
    }
  }
  return names
}

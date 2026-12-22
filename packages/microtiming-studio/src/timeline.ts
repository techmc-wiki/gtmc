import { isRecord, type DoorHalf } from "@gtmc/microtiming/wire"

import { type Config, object } from "./document"

export type Track = "intro" | "cues" | { branch: string; half?: DoorHalf }
export type CueType = "camera" | "text" | "outline"

export function cueType(cue: Config): CueType {
  if (isRecord(cue.camera)) return "camera"
  if (isRecord(cue.text)) return "text"
  if (isRecord(cue.outline)) return "outline"
  throw new Error("Unrecognized presentation cue. Use the JSON source to edit it.")
}

function entries(data: Config, track: Track): unknown[] {
  if (typeof track === "string") {
    if (data[track] === undefined) data[track] = []
    const cues = data[track]
    if (!Array.isArray(cues)) throw new Error(`Expected a list of ${track} entries.`)
    return cues
  }
  const { branch, half } = track
  if (!branch) throw new Error("Enter a branch key.")
  if (data.branches === undefined) data.branches = Object.create(null)
  const branches = object(data.branches)
  if (!Object.hasOwn(branches, branch)) branches[branch] = half ? {} : []
  const target = branches[branch]
  if (!half && Array.isArray(target)) return target
  if (half && isRecord(target)) {
    if (target[half] === undefined) target[half] = []
    const cues = target[half]
    if (Array.isArray(cues)) return cues
  }
  throw new Error("A branch can target either the whole track or individual door halves, not both.")
}

export function putCue(data: Config, track: Track, index: number | undefined, cue: Config) {
  const list = entries(data, track)
  if (index === undefined) {
    list.push(cue)
    return
  }
  const previous = object(list[index])
  const before = cueType(previous)
  const after = cueType(cue)
  const body = object(cue[after])
  if (before !== after) delete previous[before]
  if (after === "outline" && isRecord(previous.outline)) delete previous.outline.color
  previous[after] = { ...(isRecord(previous[after]) ? previous[after] : {}), ...body }
  if (cue.ticks === undefined) delete previous.ticks
  else previous.ticks = cue.ticks
  if (isRecord(cue.at)) {
    const at = object(previous.at)
    for (const key of ["event", "gameTick", "block", "nth", "pos"]) delete at[key]
    Object.assign(at, cue.at)
  }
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
  if (next < 0 || next >= list.length) throw new Error("Cannot move a cue beyond this track.")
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

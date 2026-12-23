import { type DoorHalf, isRecord } from "@gtmc/microtiming/wire"

import { type Config, isText, object, record } from "./document"

export type Track = "intro" | "cues" | { branch: string; half?: DoorHalf }
export type CueType = "camera" | "text" | "outline"

export function cueTypes(track?: Track): CueType[] {
  return track === "intro" ? ["camera", "text"] : ["camera", "text", "outline"]
}

/** The kind of a cue, or undefined unless it is an object with exactly one body its track takes. */
export function cueType(track: Track, value: unknown): CueType | undefined {
  const cue = record(value)
  const bodies = cueTypes(track).filter((type) => cue[type] !== undefined)
  return bodies.length === 1 ? bodies[0] : undefined
}

function cueList(owner: Config, key: string): unknown[] {
  if (owner[key] === undefined) owner[key] = []
  const cues = owner[key]
  if (!Array.isArray(cues)) throw new Error(`Expected a list of ${key} entries.`)
  return cues
}

function entries(data: Config, track: Track): unknown[] {
  if (typeof track === "string") return cueList(data, track)
  const { branch, half } = track
  if (!branch) throw new Error("Enter a branch key.")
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
  throw new Error("A branch can target either the whole track or individual door halves, not both.")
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
    throw new Error("Unrecognized presentation cue. Use the JSON source to edit it.")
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
  const { defaultRoot, nodes } = data
  if (!isRecord(nodes)) {
    if (!isText(defaultRoot)) return []
    const subset = record(data.explore).actions
    const actions = Array.isArray(subset)
      ? subset.filter(isText)
      : Object.keys(record(data.actions))
    return actions.map((key) => `${defaultRoot}.${key}`)
  }
  const names: string[] = []
  for (const [label, raw] of Object.entries(nodes)) {
    const node = record(raw)
    if (node.next) names.push(label)
    for (const action of Object.keys(record(node.on))) names.push(`${label}.${action}`)
  }
  return names
}

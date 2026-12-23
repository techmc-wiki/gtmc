import { isRecord, MAX_EDGE_GT, STEP_KINDS, type StepKind } from "@gtmc/microtiming/wire"

import {
  type Config,
  fault,
  faults,
  fixInSource,
  isNumber,
  isPosition,
  isText,
  readAs,
  record,
  shown,
  shownPosition,
  shownTicks,
} from "./document"
import { type CueType, cueType, cueTypes, moveCue, putCue, removeCue, type Track } from "./timeline"
import {
  button,
  coordinates,
  dependent,
  type Editor,
  el,
  field,
  group,
  hint,
  input,
  item,
  numeric,
  section,
  select,
  tools,
} from "./ui"

const isStepKind = (value: unknown): value is StepKind =>
  isText(value) && Object.hasOwn(STEP_KINDS, value)

function anchorFields(editor: Editor, at: Config) {
  const kind = select(
    [
      ["tick", "Game tick"],
      ["event", "Simulation event"],
    ],
    at.event === undefined ? "tick" : "event",
  )
  const gameTick = readAs(isNumber, at.gameTick)
  const tick = numeric(gameTick ?? 0, 0)
  const filter = numeric(gameTick, 0, Number.MAX_SAFE_INTEGER, false)
  filter.placeholder = "Any tick"
  const event = select(Object.keys(STEP_KINDS), readAs(isStepKind, at.event) ?? "world.write")
  const block = input(readAs(isText, at.block), false)
  block.placeholder = "Any block"
  const nth = numeric(readAs(isNumber, at.nth), 1, Number.MAX_SAFE_INTEGER, false)
  nth.placeholder = "Unique match"
  const pos = coordinates(
    "Event position",
    readAs(isPosition, at.pos) ?? editor.selected?.()?.pos,
    editor.selected,
    (id) => {
      block.value = id
    },
  )
  const details = dependent(kind, () =>
    kind.value === "tick"
      ? [field("Game tick", tick)]
      : [
          field("Event", event),
          pos.row,
          field("Registry ID · optional", block),
          group(field("Game tick · optional", filter), field("Occurrence · optional", nth)),
          hint("If several events match, choose an occurrence starting at 1."),
        ],
  )
  function read(): Config {
    if (kind.value === "tick") return { gameTick: tick.valueAsNumber }
    const anchor: Config = { event: event.value, pos: pos.read() }
    if (block.value.trim()) anchor.block = block.value.trim()
    if (filter.value) anchor.gameTick = filter.valueAsNumber
    if (nth.value) anchor.nth = nth.valueAsNumber
    return anchor
  }
  return { fields: [field("Start at", kind), details], read }
}

function branchFields(names: string[]) {
  const name = input(names[0])
  name.placeholder = "cold.reset"
  const half = select(
    [
      ["", "Whole branch"],
      ["lower", "Lower half"],
      ["upper", "Upper half"],
    ],
    "",
  )
  const fields: HTMLElement[] = []
  if (names.length) {
    const preset = select([...names, ["", "Custom key…"]], names[0])
    fields.push(
      field("Branch", preset),
      dependent(preset, () => (preset.value ? [] : [field("Branch key", name)])),
    )
    preset.addEventListener("change", () => {
      name.value = preset.value
    })
  } else fields.push(field("Branch key", name))
  fields.push(
    hint("Use node.action for a click or the source node name for an automatic transition."),
    field("Door track", half),
  )
  function read(): Track {
    const branch = name.value.trim()
    if (half.value === "upper" || half.value === "lower") return { branch, half: half.value }
    return { branch }
  }
  return { fields, read }
}

function editCue(
  editor: Editor,
  names: string[],
  track?: Track,
  cue: Config = {},
  index?: number,
  current: CueType = "camera",
) {
  const intro = track === "intro"
  const type = select(cueTypes(track), current)
  const branch = track === undefined ? branchFields(names) : undefined
  const anchor = intro ? undefined : anchorFields(editor, record(cue.at))
  const camera = record(cue.camera)
  const yaw = numeric(readAs(isNumber, camera.yaw) ?? 0, -360, 360)
  const pitch = numeric(readAs(isNumber, camera.pitch) ?? 0, -360, 360)
  yaw.step = pitch.step = "any"
  const duration = numeric(
    readAs(isNumber, camera.ticks) ?? readAs(isNumber, cue.ticks) ?? 20,
    1,
    MAX_EDGE_GT,
  )
  const text = record(cue.text)
  const en = el("textarea", "", readAs(isText, text.en) ?? "")
  const zh = el("textarea", "", readAs(isText, text.zh) ?? "")
  for (const area of [en, zh]) {
    area.rows = 3
    area.required = true
    area.maxLength = 500
  }
  const outline = record(cue.outline)
  const pos = coordinates(
    "Outline position",
    readAs(isPosition, outline.pos) ?? editor.selected?.()?.pos,
    editor.selected,
  )
  const color = input(readAs(isText, outline.color), false)
  color.placeholder = "Default"
  const body = dependent(type, () => {
    if (type.value === "outline") return [pos.row, field("Color · optional", color)]
    const controls: HTMLElement[] =
      type.value === "camera"
        ? [group(field("Yaw (°)", yaw), field("Pitch (°)", pitch))]
        : [field("English", en), field("中文", zh)]
    if (!intro || type.value === "camera") controls.push(field("Duration · game ticks", duration))
    return controls
  })
  const fields = [...(branch?.fields ?? []), field("Cue", type), ...(anchor?.fields ?? []), body]
  editor.edit(index === undefined ? "Add cue" : "Edit cue", fields, (draft) => {
    const value: Config = {}
    if (anchor) value.at = anchor.read()
    if (type.value === "camera") {
      value.camera = {
        yaw: yaw.valueAsNumber,
        pitch: pitch.valueAsNumber,
        ticks: duration.valueAsNumber,
      }
    } else if (type.value === "text") {
      value.text = { en: en.value, zh: zh.value }
      if (!intro) value.ticks = duration.valueAsNumber
    } else {
      value.outline = color.value ? { pos: pos.read(), color: color.value } : { pos: pos.read() }
    }
    putCue(draft, track ?? branch!.read(), index, value)
  })
}

function describeAnchor(at: unknown) {
  if (!isRecord(at)) return fault("Start", at)
  const { block, event, gameTick, nth, pos } = at
  const parts: string[] = []
  if (gameTick !== undefined) {
    parts.push(shown("Tick", gameTick, isNumber, (tick) => `Tick ${tick}`))
  }
  if (event !== undefined) {
    parts.push(shown("Event", event, isStepKind))
    if (!isPosition(pos)) parts.push(fault("Position", pos))
  }
  if (!parts.length) parts.push(fault("Start", undefined))
  parts.push(
    ...faults([
      ["Block", block, isText],
      ["Occurrence", nth, isNumber],
    ]),
  )
  return parts.join(" · ")
}

function describeCue(track: Track, cue: Config, type: CueType) {
  const body = cue[type]
  if (!isRecord(body)) return fault("Cue", body)
  if (type === "camera") {
    return [
      shown("Yaw", body.yaw, isNumber, (yaw) => `Yaw ${yaw}°`),
      shown("Pitch", body.pitch, isNumber, (pitch) => `Pitch ${pitch}°`),
      shownTicks(body.ticks),
    ].join(" · ")
  }
  if (type === "text") {
    const ticks = track === "intro" && cue.ticks === undefined ? "" : ` · ${shownTicks(cue.ticks)}`
    return `${shown("English", body.en, isText)}\n${shown("中文", body.zh, isText)}${ticks}`
  }
  const color = body.color === undefined ? "" : ` · ${shown("Color", body.color, isText)}`
  return `${shownPosition("Position", body.pos)}${color}`
}

export function presentation(editor: Editor, names: string[]) {
  const { data, change } = editor
  function lane(title: string, track: Track, cues: unknown) {
    const add = button("Add cue", () => editCue(editor, names, track), "mt-primary")
    const box = section(title, add)
    if (cues !== undefined && !Array.isArray(cues)) {
      const key = typeof track === "string" ? track : (track.half ?? track.branch)
      add.disabled = true
      box.append(el("p", "mt-warning", fixInSource(key, "a list")))
      return box
    }
    if (!cues?.length) {
      box.append(
        hint(
          track === "intro"
            ? "Show a camera move or caption at the start of each branch."
            : "Add a camera move, bilingual caption or block outline at a tick or event.",
        ),
      )
      return box
    }
    const timeline = el("ol", "mt-timeline")
    cues.forEach((value: unknown, index) => {
      const cue = record(value)
      const type = cueType(track, value)
      const step = !isRecord(value) || (track === "intro" && cue.at === undefined)
      const when = step ? `Step ${index + 1}` : describeAnchor(cue.at)
      const earlier = button("↑", () => change((draft) => moveCue(draft, track, index, -1)))
      const later = button("↓", () => change((draft) => moveCue(draft, track, index, 1)))
      earlier.disabled = index === 0
      later.disabled = index === cues.length - 1
      earlier.title = "Move earlier in declaration order"
      later.title = "Move later in declaration order"
      earlier.setAttribute("aria-label", earlier.title)
      later.setAttribute("aria-label", later.title)
      const remove = button(
        "Remove",
        () => change((draft) => removeCue(draft, track, index)),
        "mt-danger",
      )
      const row = type
        ? item(
            type,
            describeCue(track, cue, type),
            button("Edit", () => editCue(editor, names, track, cue, index, type)),
            remove,
          )
        : item("Unrecognized", fault("Cue", value), remove)
      timeline.append(
        el(
          "li",
          "mt-cue",
          el("div", "mt-heading", el("span", "mt-when", when), tools(earlier, later)),
          row,
        ),
      )
    })
    box.append(timeline)
    return box
  }
  const tracks = [lane("Intro", "intro", data.intro), lane("All branches", "cues", data.cues)]
  const add = button("Add branch cue", () => editCue(editor, names))
  const branches = section("Specific branches", add)
  branches.append(
    hint("Cues play at their anchors. Reorder cues to control their order at the same anchor."),
  )
  tracks.push(branches)
  if (data.branches !== undefined && !isRecord(data.branches)) {
    add.disabled = true
    branches.append(el("p", "mt-warning", fixInSource("branches", "an object")))
  }
  for (const [branch, value] of Object.entries(record(data.branches))) {
    if (!isRecord(value)) {
      tracks.push(lane(branch, { branch }, value))
      continue
    }
    for (const half of ["lower", "upper"] as const) {
      if (value[half] !== undefined) {
        tracks.push(lane(`${branch} · ${half}`, { branch, half }, value[half]))
      }
    }
    for (const key of Object.keys(value)) {
      if (key === "lower" || key === "upper") continue
      branches.append(
        el(
          "p",
          "mt-warning",
          `“${branch}” has “${key}” beside its door halves. Fix it in the JSON source.`,
        ),
      )
    }
  }
  return tracks
}

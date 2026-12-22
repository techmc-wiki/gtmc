import { isRecord, MAX_EDGE_GT, STEP_KINDS } from "@gtmc/microtiming/wire"

import { type Config, object, position } from "./document"
import { cueType, moveCue, putCue, removeCue, type Track } from "./timeline"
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

function anchorFields(editor: Editor, at: Config) {
  const kind = select(
    [
      ["tick", "Game tick"],
      ["event", "Simulation event"],
    ],
    at.event ? "event" : "tick",
  )
  const tick = numeric(at.gameTick ?? 0, 0)
  const filter = numeric(at.gameTick, 0, Number.MAX_SAFE_INTEGER, false)
  filter.placeholder = "Any tick"
  const event = select(Object.keys(STEP_KINDS), at.event ?? "world.write")
  const block = input(at.block, false)
  block.placeholder = "Any block"
  const nth = numeric(at.nth, 1, Number.MAX_SAFE_INTEGER, false)
  nth.placeholder = "Unique match"
  const pos = coordinates(
    "Event position",
    at.pos ?? editor.selected?.()?.pos ?? [0, 0, 0],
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

function editCue(editor: Editor, names: string[], track?: Track, cue: Config = {}, index?: number) {
  const intro = track === "intro"
  const type = select(
    intro ? ["camera", "text"] : ["camera", "text", "outline"],
    index === undefined ? "camera" : cueType(cue),
  )
  const branch = track === undefined ? branchFields(names) : undefined
  const anchor = intro ? undefined : anchorFields(editor, isRecord(cue.at) ? cue.at : {})
  const camera = isRecord(cue.camera) ? cue.camera : {}
  const yaw = numeric(camera.yaw ?? 0, -360, 360)
  const pitch = numeric(camera.pitch ?? 0, -360, 360)
  yaw.step = pitch.step = "any"
  const duration = numeric(camera.ticks ?? cue.ticks ?? 20, 1, MAX_EDGE_GT)
  const text = isRecord(cue.text) ? cue.text : {}
  const en = el("textarea", "", String(text.en ?? ""))
  const zh = el("textarea", "", String(text.zh ?? ""))
  for (const area of [en, zh]) {
    area.rows = 3
    area.required = true
    area.maxLength = 500
  }
  const outline = isRecord(cue.outline) ? cue.outline : {}
  const pos = coordinates(
    "Outline position",
    outline.pos ?? editor.selected?.()?.pos ?? [0, 0, 0],
    editor.selected,
  )
  const color = input(outline.color, false)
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

function summary(cue: Config) {
  if (isRecord(cue.camera)) {
    return `Yaw ${cue.camera.yaw}° · Pitch ${cue.camera.pitch}° · ${cue.camera.ticks} gt`
  }
  if (isRecord(cue.text)) {
    return `${cue.text.en}\n${cue.text.zh}${cue.ticks ? ` · ${cue.ticks} gt` : ""}`
  }
  const outline = object(cue.outline)
  return `${position(outline.pos).join(", ")}${outline.color ? ` · ${outline.color}` : ""}`
}

export function presentation(editor: Editor, names: string[]) {
  const { data, change } = editor
  function lane(title: string, track: Track, cues: unknown) {
    const box = section(
      title,
      button("Add cue", () => editCue(editor, names, track), "mt-primary"),
    )
    if (!Array.isArray(cues) || !cues.length) {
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
    cues.forEach((value, index) => {
      const cue = object(value)
      const at = isRecord(cue.at) ? cue.at : undefined
      const when = at
        ? [at.gameTick !== undefined ? `Tick ${at.gameTick}` : "", at.event]
            .filter(Boolean)
            .join(" · ")
        : `Step ${index + 1}`
      const earlier = button("↑", () => change((draft) => moveCue(draft, track, index, -1)))
      const later = button("↓", () => change((draft) => moveCue(draft, track, index, 1)))
      earlier.disabled = index === 0
      later.disabled = index === cues.length - 1
      earlier.title = "Move earlier in declaration order"
      later.title = "Move later in declaration order"
      earlier.setAttribute("aria-label", earlier.title)
      later.setAttribute("aria-label", later.title)
      const row = item(
        cueType(cue),
        summary(cue),
        button("Edit", () => editCue(editor, names, track, cue, index)),
        button("Remove", () => change((draft) => removeCue(draft, track, index)), "mt-danger"),
      )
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
  const branches = section(
    "Specific branches",
    button("Add branch cue", () => editCue(editor, names)),
  )
  branches.append(
    hint("Cues play at their anchors. Reorder cues to control their order at the same anchor."),
  )
  tracks.push(branches)
  if (isRecord(data.branches)) {
    for (const [branch, value] of Object.entries(data.branches)) {
      if (Array.isArray(value)) tracks.push(lane(branch, { branch }, value))
      else {
        const halves = object(value)
        for (const half of ["lower", "upper"] as const) {
          if (halves[half] !== undefined) {
            tracks.push(lane(`${branch} · ${half}`, { branch, half }, halves[half]))
          }
        }
      }
    }
  }
  return tracks
}

import { isRecord, MAX_EDGE_GT, STEP_KINDS, type StepKind } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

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
import {
  type CueType,
  cueType,
  cueTypes,
  findCue,
  moveCue,
  putCue,
  removeCue,
  saveCue,
  type Track,
  trackCues,
} from "./timeline"
import {
  button,
  type Conflict,
  coordinates,
  dependent,
  type Editor,
  el,
  field,
  group,
  hint,
  input,
  item,
  listRows,
  numeric,
  section,
  select,
  tools,
} from "./ui"

const isStepKind = (value: unknown): value is StepKind =>
  isText(value) && Object.hasOwn(STEP_KINDS, value)

const CUE_LABELS: Record<CueType, string> = {
  camera: l10n.t("camera"),
  text: l10n.t("text"),
  outline: l10n.t("outline"),
}

function anchorFields(editor: Editor, at: Config) {
  const kind = select(
    [
      ["tick", l10n.t("Game tick")],
      ["event", l10n.t("Simulation event")],
    ],
    at.event === undefined ? "tick" : "event",
  )
  const gameTick = readAs(isNumber, at.gameTick)
  const tick = numeric(gameTick ?? 0, 0)
  const filter = numeric(gameTick, 0, Number.MAX_SAFE_INTEGER, false)
  filter.placeholder = l10n.t("Any tick")
  const event = select(Object.keys(STEP_KINDS), readAs(isStepKind, at.event) ?? "world.write")
  const block = input(readAs(isText, at.block), false)
  block.placeholder = l10n.t("Any block")
  const nth = numeric(readAs(isNumber, at.nth), 1, Number.MAX_SAFE_INTEGER, false)
  nth.placeholder = l10n.t("Unique match")
  const pos = coordinates(
    l10n.t("Event position"),
    readAs(isPosition, at.pos) ?? editor.selected()?.pos,
    editor.selected,
    (id) => {
      block.value = id
    },
  )
  const details = dependent(kind, () =>
    kind.value === "tick"
      ? [field(l10n.t("Game tick"), tick)]
      : [
          field(l10n.t("Event"), event),
          pos.row,
          field(l10n.t("Registry ID · optional"), block),
          group(
            field(l10n.t("Game tick · optional"), filter),
            field(l10n.t("Occurrence · optional"), nth),
          ),
          hint(l10n.t("If several events match, choose an occurrence starting at 1.")),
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
  return { fields: [field(l10n.t("Start at"), kind), details], read }
}

function branchFields(names: string[]) {
  const name = input(names[0])
  name.placeholder = "cold.reset"
  const half = select(
    [
      ["", l10n.t("Whole branch")],
      ["lower", l10n.t("Lower half")],
      ["upper", l10n.t("Upper half")],
    ],
    "",
  )
  const fields: HTMLElement[] = []
  if (names.length) {
    const preset = select([...names, ["", l10n.t("Custom key…")]], names[0])
    fields.push(
      field(l10n.t("Branch"), preset),
      dependent(preset, () => (preset.value ? [] : [field(l10n.t("Branch key"), name)])),
    )
    preset.addEventListener("change", () => {
      name.value = preset.value
    })
  } else fields.push(field(l10n.t("Branch key"), name))
  fields.push(
    hint(
      l10n.t(
        "For a click, enter state.action. For a state that continues by itself, enter its name.",
      ),
    ),
    field(l10n.t("Door track"), half),
  )
  function read(): Track {
    const branch = name.value.trim()
    if (half.value === "upper" || half.value === "lower") return { branch, half: half.value }
    return { branch }
  }
  return { fields, read }
}

/** Names the list of a track among the lists of the panel. */
const listOf = (track: Track) =>
  typeof track === "string" ? track : `branches/${track.branch}/${track.half ?? ""}`

interface OpenedCue {
  index: number
  cue: Config
  type: CueType
}

function cueConflict(
  editor: Editor,
  now: Editor,
  track?: Track,
  opened?: OpenedCue,
): Conflict | undefined {
  if (track === undefined) {
    const { branches } = now
    const gone = branches && editor.branches?.filter((name) => !branches.includes(name))
    if (!gone?.length) return undefined
    return {
      notice: l10n.t(
        "The interaction file changed and no longer has these branches: {0}. Overwrite adds the cue to the chosen branch anyway.",
        gone.join(", "),
      ),
      reopen: () => editCue(now),
    }
  }
  if (!opened) return undefined
  const { index } = opened
  const cues = trackCues(now.data, track)
  if (findCue(cues, index, opened.cue) !== undefined) return undefined
  if (index >= cues.length) {
    return {
      notice: l10n.t(
        "This cue was removed outside this form. Overwrite adds it at the end of its track.",
      ),
    }
  }
  const { type, when, title, description } = describeRow(track, cues[index], index)
  return {
    notice: l10n.t(
      "This cue changed outside this form. Its position now holds:\n{0} · {1}\n{2}\nOverwrite replaces that cue.",
      when,
      title,
      description,
    ),
    reopen: type ? () => editCue(now, track, { index, cue: record(cues[index]), type }) : undefined,
  }
}

function editCue(editor: Editor, track?: Track, opened?: OpenedCue) {
  const intro = track === "intro"
  const cue = opened?.cue ?? {}
  const type = select(
    cueTypes(track).map((id) => [id, CUE_LABELS[id]]),
    opened?.type ?? "camera",
  )
  const branch = track === undefined ? branchFields(editor.branches ?? []) : undefined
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
    l10n.t("Outline position"),
    readAs(isPosition, outline.pos) ?? editor.selected()?.pos,
    editor.selected,
  )
  const color = input(readAs(isText, outline.color), false)
  color.placeholder = l10n.t("Default")
  const body = dependent(type, () => {
    if (type.value === "outline") return [pos.row, field(l10n.t("Color · optional"), color)]
    const controls: HTMLElement[] =
      type.value === "camera"
        ? [group(field(l10n.t("Yaw (°)"), yaw), field(l10n.t("Pitch (°)"), pitch))]
        : [field(l10n.t("English"), en), field("中文", zh)]
    if (!intro || type.value === "camera") {
      controls.push(field(l10n.t("Duration · game ticks"), duration))
    }
    return controls
  })
  const fields = [
    ...(branch?.fields ?? []),
    field(l10n.t("Cue"), type),
    ...(anchor?.fields ?? []),
    body,
  ]
  const save = (draft: Config) => {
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
    const to = track ?? branch!.read()
    const cues = trackCues(draft, to)
    const found = opened && findCue(cues, opened.index, opened.cue)
    const index = found ?? Math.min(opened?.index ?? cues.length, cues.length)
    if (track && opened) saveCue(draft, track, opened.index, opened.cue, value)
    else putCue(draft, to, undefined, value)
    return { list: listOf(to), key: String(index) }
  }
  editor.edit({
    place(now) {
      if (track === undefined) return { list: "branches" }
      if (!opened) return { list: listOf(track) }
      const { index } = opened
      const at = findCue(trackCues(now, track), index, opened.cue) ?? index
      return { list: listOf(track), key: String(at) }
    },
    title: opened ? l10n.t("Edit cue") : l10n.t("Add cue"),
    fields,
    save,
    conflict: (now) => cueConflict(editor, now, track, opened),
  })
}

function describeAnchor(at: unknown) {
  if (!isRecord(at)) return fault(l10n.t("Start"), at)
  const { block, event, gameTick, nth, pos } = at
  const parts: string[] = []
  if (gameTick !== undefined) {
    parts.push(shown(l10n.t("Tick"), gameTick, isNumber, (tick) => l10n.t("Tick {0}", tick)))
  }
  if (event !== undefined) {
    parts.push(shown(l10n.t("Event"), event, isStepKind))
    if (!isPosition(pos)) parts.push(fault(l10n.t("Position"), pos))
  }
  if (!parts.length) parts.push(fault(l10n.t("Start"), undefined))
  parts.push(
    ...faults([
      [l10n.t("Block"), block, isText],
      [l10n.t("Occurrence"), nth, isNumber],
    ]),
  )
  return parts.join(" · ")
}

function describeCue(track: Track, cue: Config, type: CueType) {
  const body = cue[type]
  if (!isRecord(body)) return fault(l10n.t("Cue"), body)
  if (type === "camera") {
    return [
      shown(l10n.t("Yaw"), body.yaw, isNumber, (yaw) => l10n.t("Yaw {0}°", yaw)),
      shown(l10n.t("Pitch"), body.pitch, isNumber, (pitch) => l10n.t("Pitch {0}°", pitch)),
      shownTicks(body.ticks),
    ].join(" · ")
  }
  if (type === "text") {
    const ticks = track === "intro" && cue.ticks === undefined ? "" : ` · ${shownTicks(cue.ticks)}`
    return `${shown(l10n.t("English"), body.en, isText)}\n${shown("中文", body.zh, isText)}${ticks}`
  }
  const color = body.color === undefined ? "" : ` · ${shown(l10n.t("Color"), body.color, isText)}`
  return `${shownPosition(l10n.t("Position"), body.pos)}${color}`
}

function describeRow(track: Track, value: unknown, index: number) {
  const cue = record(value)
  const type = cueType(track, value)
  const step = !isRecord(value) || (track === "intro" && cue.at === undefined)
  return {
    type,
    when: step ? l10n.t("Step {0}", index + 1) : describeAnchor(cue.at),
    title: type ? CUE_LABELS[type] : l10n.t("Unrecognized"),
    description: type ? describeCue(track, cue, type) : fault(l10n.t("Cue"), value),
  }
}

const timeline = (rows: HTMLElement[]) =>
  el("ol", "mt-timeline", ...rows.map((row) => el("li", "mt-cue", row)))

export function presentation(editor: Editor) {
  const { data, change, open } = editor
  const lists = new Set<string>()
  function cueRow(track: Track, value: unknown, index: number, last: number) {
    const { type, when, title, description } = describeRow(track, value, index)
    const earlier = button("↑", () => change((draft) => moveCue(draft, track, index, -1)))
    const later = button("↓", () => change((draft) => moveCue(draft, track, index, 1)))
    earlier.disabled = index === 0
    later.disabled = index === last
    earlier.title = l10n.t("Move earlier in declaration order")
    later.title = l10n.t("Move later in declaration order")
    earlier.setAttribute("aria-label", earlier.title)
    later.setAttribute("aria-label", later.title)
    const remove = button(
      l10n.t("Remove"),
      () => change((draft) => removeCue(draft, track, index)),
      "mt-danger",
    )
    const actions = [remove]
    if (type) {
      const opened = { index, cue: record(value), type }
      actions.unshift(button(l10n.t("Edit"), () => editCue(editor, track, opened)))
    }
    return el(
      "div",
      "",
      el("div", "mt-heading", el("span", "mt-when", when), tools(earlier, later)),
      item(title, description, actions),
    )
  }
  function lane(title: string, track: Track, value: unknown) {
    const name = listOf(track)
    lists.add(name)
    const add = button(l10n.t("Add cue"), () => editCue(editor, track), "mt-primary")
    const box = section(name, title, add)
    const cues: unknown[] = Array.isArray(value) ? value : []
    const rows = listRows(
      editor,
      name,
      cues.map((cue, index) => [String(index), cueRow(track, cue, index, cues.length - 1)]),
    )
    if (value !== undefined && !Array.isArray(value)) {
      const key = typeof track === "string" ? track : (track.half ?? track.branch)
      add.disabled = true
      box.append(el("p", "mt-warning", fixInSource(key, "a list")))
    } else if (!rows.length) {
      box.append(
        hint(
          track === "intro"
            ? l10n.t("Show a camera move or caption at the start of each branch.")
            : l10n.t("Add a camera move, bilingual caption or block outline at a tick or event."),
        ),
      )
    }
    if (rows.length) box.append(timeline(rows))
    return box
  }
  const tracks = [
    lane(l10n.t("Intro"), "intro", data.intro),
    lane(l10n.t("All branches"), "cues", data.cues),
  ]
  const add = button(l10n.t("Add branch cue"), () => editCue(editor))
  const branches = section("branches", l10n.t("Specific branches"), add)
  branches.append(
    hint(
      l10n.t("Cues play at their anchors. Reorder cues to control their order at the same anchor."),
    ),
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
        const label = half === "lower" ? l10n.t("lower") : l10n.t("upper")
        tracks.push(lane(`${branch} · ${label}`, { branch, half }, value[half]))
      }
    }
    for (const key of Object.keys(value)) {
      if (key === "lower" || key === "upper") continue
      branches.append(
        el(
          "p",
          "mt-warning",
          l10n.t("“{0}” has “{1}” beside its door halves. Fix it in the JSON source.", branch, key),
        ),
      )
    }
  }
  // A cue for a branch still to be chosen, or for a track that was removed outside the form.
  if (open && !lists.has(open.list)) branches.append(timeline([open.slot]))
  return tracks
}

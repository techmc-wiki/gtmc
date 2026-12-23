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
  branchLabel,
  colorLabel,
  colorOptions,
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
  advancedSettings,
  blockPosition,
  button,
  choice,
  type Conflict,
  dependent,
  type Editor,
  el,
  field,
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

const isAngle = (value: unknown): value is number => isNumber(value) && Math.abs(value) <= 360

const isDuration = (value: unknown): value is number =>
  isNumber(value) && Number.isInteger(value) && value >= 1 && value <= MAX_EDGE_GT

const kinds: Record<CueType, { label: string; explanation: string }> = {
  camera: {
    label: l10n.t("Turn the view"),
    explanation: l10n.t("Turns the view around the schematic."),
  },
  text: {
    label: l10n.t("Caption"),
    explanation: l10n.t("Shows a message in English and Chinese."),
  },
  outline: {
    label: l10n.t("Outline a block"),
    explanation: l10n.t("Draws a frame around one block."),
  },
}

/** Faults of the values that a camera cue has to have although the player does not use them. */
function unusedCameraFaults({ pitch, ticks }: Config) {
  const lines: string[] = []
  if (!isAngle(pitch)) lines.push(fault(l10n.t("Pitch"), pitch))
  if (!isDuration(ticks)) lines.push(fault(l10n.t("Duration"), ticks))
  return lines
}

/** A number of degrees that can also be set by turning the view. */
function turnFields(editor: Editor, yaw: unknown, onStart: () => void) {
  const degrees = numeric(readAs(isNumber, yaw) ?? 0, -360, 360)
  degrees.step = "any"
  let running: (() => void) | undefined
  const control = button(l10n.t("Set in the picture"), () => {
    if (running) stop()
    else start()
  })
  function stop() {
    running?.()
    running = undefined
    control.textContent = l10n.t("Set in the picture")
  }
  function start() {
    onStart()
    // The view turns on from the amount that the form holds.
    const from = degrees.valueAsNumber || 0
    running = editor.picture()?.watchTurn((turned) => {
      degrees.value = String(Math.max(-360, Math.min(360, Math.round(from + turned))))
    })
    control.textContent = l10n.t("Done")
  }
  degrees.addEventListener("input", stop)
  const fields = [
    field(l10n.t("Turn by (degrees)"), degrees),
    tools(control),
    hint(
      l10n.t(
        "This adds to earlier turns. A positive number turns the view the way dragging to the right does.",
      ),
    ),
  ]
  return { fields, control, stop, read: () => degrees.valueAsNumber }
}

function anchorFields(editor: Editor, at: Config, onStart: () => void) {
  const start = choice<"tick" | "event">(
    l10n.t("Start"),
    [
      ["tick", l10n.t("At a tick")],
      ["event", l10n.t("At an event")],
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
  const position = blockPosition(
    editor,
    l10n.t("Event position"),
    l10n.t("Pick in the picture"),
    l10n.t("Choose the block where the event happens"),
    readAs(isPosition, at.pos) ?? editor.selected(),
    onStart,
  )
  const filters: [label: string, control: HTMLInputElement, note?: string][] = [
    [l10n.t("Registry ID"), block],
    [l10n.t("Game tick"), filter],
    [
      l10n.t("Occurrence"),
      nth,
      l10n.t("If several events match, choose an occurrence starting at 1."),
    ],
  ]
  const advanced = advancedSettings()
  advanced.show(
    filters.map(([label, control, note]) => ({
      label,
      fields: note ? [field(label, control), hint(note)] : [field(label, control)],
      unusual: () => control.value !== "",
    })),
  )
  if (anchorFaults(at).length) advanced.element.open = true
  const details = dependent(start.element, () =>
    start.value() === "tick"
      ? [field(l10n.t("Game tick"), tick)]
      : [field(l10n.t("Event"), event), position.row, advanced.element],
  )
  function read(): Config {
    if (start.value() === "tick") return { gameTick: tick.valueAsNumber }
    const anchor: Config = { event: event.value, pos: position.read() }
    if (block.value.trim()) anchor.block = block.value.trim()
    if (filter.value) anchor.gameTick = filter.valueAsNumber
    if (nth.value) anchor.nth = nth.valueAsNumber
    return anchor
  }
  return { start, position, fields: [start.element, details], read }
}

/** Chooses a branch. One that is not listed is entered by its key. */
function branchFields(editor: Editor) {
  const branches = editor.branches ?? []
  const saved = record(editor.data.branches)
  const key = input("")
  key.placeholder = "cold.reset"
  const half = select(
    [
      ["", l10n.t("Both halves")],
      ["lower", l10n.t("Lower half")],
      ["upper", l10n.t("Upper half")],
    ],
    "",
  )
  const listed = select(
    [
      ...branches.map((branch): [string, string] => [branch.key, branchLabel(branch)]),
      ["", l10n.t("Custom key…")],
    ],
    branches.length ? branches[0].key : "",
  )
  const hasHalves = () =>
    !listed.value ||
    isRecord(saved[listed.value]) ||
    branches.some((branch) => branch.key === listed.value && branch.halves)
  const details = dependent(listed, () => {
    const fields: HTMLElement[] = []
    if (!listed.value) {
      fields.push(
        field(l10n.t("Branch key"), key),
        hint(
          l10n.t(
            "For a click, enter state.action. For a state that continues by itself, enter its name.",
          ),
        ),
      )
    }
    if (hasHalves()) fields.push(field(l10n.t("Which half was clicked"), half))
    return fields
  })
  function read(): Track {
    const branch = listed.value || key.value.trim()
    if (hasHalves() && (half.value === "upper" || half.value === "lower")) {
      return { branch, half: half.value }
    }
    return { branch }
  }
  const fields = branches.length ? [field(l10n.t("Branch"), listed), details] : [details]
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
    const gone =
      branches &&
      editor.branches?.filter((branch) => branches.every((other) => other.key !== branch.key))
    if (!gone?.length) return undefined
    return {
      notice: l10n.t(
        "The interaction file changed and no longer has these branches: {0}. Overwrite adds the cue to the chosen branch anyway.",
        gone.map(branchLabel).join(", "),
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
        "This cue was removed outside this form. Overwrite adds it at the end of its list.",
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
  const kind = choice(
    l10n.t("Cue"),
    cueTypes(track).map((id): [CueType, string, string] => [
      id,
      kinds[id].label,
      kinds[id].explanation,
    ]),
    opened?.type ?? "camera",
  )
  const target = track === undefined ? branchFields(editor) : { fields: [], read: () => track }
  const anchor = intro ? undefined : anchorFields(editor, record(cue.at), stopPicture)

  const camera = record(cue.camera)
  const turn = turnFields(editor, camera.yaw, stopPicture)
  if (opened?.type === "camera") {
    const problems = unusedCameraFaults(camera)
    if (problems.length) turn.fields.push(el("p", "mt-warning", problems.join("\n")))
  }

  const text = record(cue.text)
  const en = el("textarea", "", readAs(isText, text.en) ?? "")
  const zh = el("textarea", "", readAs(isText, text.zh) ?? "")
  for (const area of [en, zh]) {
    area.rows = 3
    area.required = true
    area.maxLength = 500
  }
  const duration = numeric(readAs(isNumber, cue.ticks) ?? 20, 1, MAX_EDGE_GT)

  const outline = record(cue.outline)
  const position = blockPosition(
    editor,
    l10n.t("Outline position"),
    l10n.t("Change block"),
    l10n.t("Choose the block to outline"),
    readAs(isPosition, outline.pos) ?? editor.selected(),
    stopPicture,
  )
  const name = el("output", "")
  position.pick.control.before(name)
  const current = readAs(isText, outline.color) ?? ""
  const color = select(colorOptions(current), current)

  const body = dependent(kind.element, () => {
    if (kind.value() === "camera") return turn.fields
    if (kind.value() === "outline") return [position.row, field(l10n.t("Color"), color)]
    const captions = [field(l10n.t("English"), en), field("中文", zh)]
    return intro ? captions : [...captions, field(l10n.t("Duration · game ticks"), duration)]
  })
  const content = el(
    "div",
    "mt-stack",
    ...target.fields,
    kind.element,
    ...(anchor?.fields ?? []),
    body,
  )

  // The picture does one thing at a time for the form.
  function stopPicture() {
    turn.stop()
    position.pick.stop()
    anchor?.position.pick.stop()
  }
  let edited: typeof position | undefined
  /** Frames the position edited last, or else the first one that the cue has. */
  function frame() {
    const used: (typeof position)[] = []
    if (kind.value() === "outline") used.push(position)
    if (anchor?.start.value() === "event") used.push(anchor.position)
    const pos = (used.find((one) => one === edited) ?? used.at(0))?.read()
    editor.picture()?.frame(isPosition(pos) ? { min: pos, max: pos } : undefined)
  }
  function showPicture() {
    const picture = editor.picture()
    for (const { control } of [turn, position.pick, anchor?.position.pick ?? turn]) {
      control.hidden = !picture
    }
    const pos = position.read()
    name.textContent = picture && isPosition(pos) ? picture.name(pos) : ""
  }
  showPicture()
  for (const one of [position, anchor?.position]) {
    one?.row.addEventListener("input", () => {
      edited = one
    })
  }
  for (const element of [kind.element, anchor?.start.element]) {
    element?.addEventListener("change", stopPicture)
  }
  position.row.addEventListener("input", showPicture)
  content.addEventListener("input", frame)
  content.addEventListener("change", frame)

  function save(draft: Config) {
    const value: Config = {}
    if (anchor) value.at = anchor.read()
    if (kind.value() === "camera") {
      value.camera = {
        yaw: turn.read(),
        pitch: readAs(isAngle, camera.pitch) ?? 0,
        ticks: readAs(isDuration, camera.ticks) ?? 20,
      }
    } else if (kind.value() === "text") {
      value.text = { en: en.value, zh: zh.value }
      if (!intro) value.ticks = duration.valueAsNumber
    } else {
      const pos = position.read()
      value.outline = color.value ? { pos, color: color.value } : { pos }
    }
    const to = target.read()
    const cues = trackCues(draft, to)
    const found = opened && findCue(cues, opened.index, opened.cue)
    const index = found ?? Math.min(opened?.index ?? cues.length, cues.length)
    if (track && opened) saveCue(draft, track, opened.index, opened.cue, value)
    else putCue(draft, to, undefined, value)
    return { list: listOf(to), key: String(index) }
  }
  const shows = editor.edit({
    place(now) {
      if (track === undefined) return { list: "branches" }
      if (!opened) return { list: listOf(track) }
      const { index } = opened
      const at = findCue(trackCues(now, track), index, opened.cue) ?? index
      return { list: listOf(track), key: String(at) }
    },
    title: opened ? l10n.t("Edit cue") : l10n.t("Add cue"),
    fields: [content],
    save,
    conflict: (now) => cueConflict(editor, now, track, opened),
    leavePicture() {
      stopPicture()
      editor.picture()?.frame()
    },
    refresh() {
      showPicture()
      frame()
    },
  })
  if (shows) frame()
}

function anchorFaults({ block, nth }: Config) {
  return faults([
    [l10n.t("Registry ID"), block, isText],
    [l10n.t("Occurrence"), nth, isNumber],
  ])
}

function describeAnchor(at: unknown) {
  if (!isRecord(at)) return fault(l10n.t("Start"), at)
  const { event, gameTick, pos } = at
  const parts: string[] = []
  if (gameTick !== undefined) {
    parts.push(shown(l10n.t("Tick"), gameTick, isNumber, (tick) => l10n.t("Tick {0}", tick)))
  }
  if (event !== undefined) {
    parts.push(shown(l10n.t("Event"), event, isStepKind), shownPosition(l10n.t("Position"), pos))
  }
  if (!parts.length) parts.push(fault(l10n.t("Start"), undefined))
  return [...parts, ...anchorFaults(at)].join(" · ")
}

function describeCue(track: Track, cue: Config, type: CueType) {
  const body = cue[type]
  if (!isRecord(body)) return fault(l10n.t("Cue"), body)
  if (type === "camera") {
    const turn = shown(l10n.t("Turn by (degrees)"), body.yaw, isNumber, (degrees) =>
      l10n.t("Turn by {0}°", degrees),
    )
    return [turn, ...unusedCameraFaults(body)].join(" · ")
  }
  if (type === "text") {
    const ticks = track === "intro" && cue.ticks === undefined ? "" : ` · ${shownTicks(cue.ticks)}`
    return `${shown(l10n.t("English"), body.en, isText)}\n${shown("中文", body.zh, isText)}${ticks}`
  }
  const color =
    body.color === undefined ? "" : ` · ${shown(l10n.t("Color"), body.color, isText, colorLabel)}`
  return `${shownPosition(l10n.t("Position"), body.pos)}${color}`
}

function describeRow(track: Track, value: unknown, index: number) {
  const cue = record(value)
  const type = cueType(track, value)
  const step = !isRecord(value) || (track === "intro" && cue.at === undefined)
  return {
    type,
    when: step ? l10n.t("Step {0}", index + 1) : describeAnchor(cue.at),
    title: type ? kinds[type].label : l10n.t("Unrecognized"),
    description: type ? describeCue(track, cue, type) : fault(l10n.t("Cue"), value),
  }
}

const timeline = (rows: HTMLElement[]) =>
  el("ol", "mt-timeline", ...rows.map((row) => el("li", "mt-cue", row)))

export function presentation(editor: Editor) {
  const { data, change, open } = editor
  const picture = editor.picture()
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
    const { at, outline } = record(value)
    const pos = [record(outline).pos, record(at).pos].find(isPosition)
    return el(
      "div",
      "",
      el("div", "mt-heading", el("span", "mt-when", when), tools(earlier, later)),
      item(title, description, actions, picture && pos && (() => picture.select(pos))),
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
            ? l10n.t("Turn the view or show a caption before each branch plays.")
            : l10n.t("Turn the view, show a caption or outline a block at a tick or an event."),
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
  const branches = section("branches", l10n.t("After one click or automatic step"), add)
  branches.append(hint(l10n.t("Cues that start at the same moment play in the order listed.")))
  tracks.push(branches)
  if (data.branches !== undefined && !isRecord(data.branches)) {
    add.disabled = true
    branches.append(el("p", "mt-warning", fixInSource("branches", "an object")))
  }
  for (const [branch, value] of Object.entries(record(data.branches))) {
    const listed = editor.branches?.find(({ key }) => key === branch)
    const title = listed ? branchLabel(listed) : branch
    if (!isRecord(value)) {
      tracks.push(lane(title, { branch }, value))
      continue
    }
    for (const half of ["lower", "upper"] as const) {
      if (value[half] !== undefined) {
        const label = half === "lower" ? l10n.t("Lower half") : l10n.t("Upper half")
        tracks.push(lane(`${title} · ${label}`, { branch, half }, value[half]))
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

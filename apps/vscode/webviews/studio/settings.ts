import { incompatibleKeys, type Mode, modeOf, setMode } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import {
  boxBetween,
  type Config,
  fault,
  faults,
  fixInSource,
  isNumber,
  isPosition,
  isText,
  object,
  readAs,
  record,
  same,
  shownPosition,
} from "./document"
import type { Box } from "./picture"
import {
  button,
  check,
  type Choice,
  choice,
  coordinates,
  dependent,
  disclosure,
  type Editor,
  el,
  field,
  group,
  hint,
  input,
  item,
  listRows,
  numeric,
  picker,
  section,
  select,
  tools,
} from "./ui"

const titles: Record<Mode, string> = {
  live: l10n.t("Free run"),
  explore: l10n.t("Automatic"),
  manual: l10n.t("Manual"),
}

const place = { list: "settings", key: "all" }

/** The top-level keys the form writes or shows. */
const keys = [
  "mode",
  "defaultRoot",
  "seed",
  "randomSamples",
  "explore",
  "nodes",
  "bounds",
  "placementOffset",
  "lightLevel",
  "frameWorkLimit",
]

const isWhole = (min: unknown, max: unknown, whole: Box) => same([min, max], [whole.min, whole.max])

function describeRange(bounds: unknown, whole?: Box) {
  if (!isRecord(bounds)) return fault(l10n.t("Range"), bounds)
  const { min, max } = bounds
  if (whole && isWhole(min, max, whole)) return l10n.t("Whole schematic")
  return `${shownPosition(l10n.t("First corner of the range"), min)} → ${shownPosition(l10n.t("Second corner of the range"), max)}`
}

function modeFaults(data: Config) {
  return faults([[l10n.t("Mode"), data.mode, (value) => value === "graph" || value === "live"]])
}

/** The states that wait for a click. Only they can be the start. */
function startStates(nodes: Config) {
  return Object.keys(nodes).filter((key) => isRecord(record(nodes[key]).on))
}

/** Faults of the settings the form keeps under Advanced. */
function advancedFaults(data: Config) {
  const { defaultRoot, nodes } = data
  const current = modeOf(data)
  const explore = record(data.explore)
  const ids = Object.keys(record(data.actions))
  const lines = faults([
    [l10n.t("Placement offset"), data.placementOffset, isPosition],
    [l10n.t("Light level"), data.lightLevel, isNumber],
    [l10n.t("Work per tick"), data.frameWorkLimit, isNumber],
    [l10n.t("Random seed"), data.seed, isNumber],
    [l10n.t("Explore settings"), data.explore, isRecord],
    [
      l10n.t("Explored actions"),
      explore.actions,
      (value) => Array.isArray(value) && value.every((id) => ids.includes(id)),
    ],
    [l10n.t("Enumerate outcomes"), explore.enumerate, (value) => value === true],
    [l10n.t("Seeds"), explore.seeds, isNumber],
    [l10n.t("Samples"), data.randomSamples, isNumber],
  ])
  // Free run ignores the starting state.
  if (
    current !== "live" &&
    !(isText(defaultRoot) && (!isRecord(nodes) || startStates(nodes).includes(defaultRoot)))
  ) {
    lines.push(fault(l10n.t("Starting state"), defaultRoot))
  }
  if (current === "explore" && data.explore === undefined) {
    lines.push(fault(l10n.t("Explore settings"), undefined))
  }
  return lines
}

/** The range of the simulation. Without a picture there is no whole schematic to choose. */
function rangeFields(editor: Editor) {
  const { min, max } = record(editor.data.bounds)
  const opened = editor.picture()?.bounds
  const first = corner(
    l10n.t("First corner of the range"),
    l10n.t("Choose the first corner of the range"),
    isPosition(min) ? min : opened?.min,
  )
  const second = corner(
    l10n.t("Second corner of the range"),
    l10n.t("Choose the second corner of the range"),
    isPosition(max) ? max : opened?.max,
  )
  const corners = el(
    "div",
    "mt-stack",
    first.row,
    second.row,
    hint(l10n.t("The range includes both corners. They can be empty blocks.")),
  )
  const chooser = el("div", "mt-stack")
  const element = el("div", "mt-stack", chooser, corners)
  let extent: Choice<"whole" | "custom"> | undefined

  function corner(title: string, prompt: string, value: unknown) {
    const { row, read, write } = coordinates(title, value)
    const pick = picker(editor, l10n.t("Pick in the picture"), () => {
      // The picture runs one pick at a time.
      stopPicks()
      return { prompt, reject: () => undefined, done: write }
    })
    row.append(tools(pick.control))
    return { row, read, write, pick }
  }
  function stopPicks() {
    first.pick.stop()
    second.pick.stop()
  }
  /** The corners always hold the range, also while they are hidden. */
  function follow() {
    const whole = editor.picture()?.bounds
    corners.hidden = whole !== undefined && extent?.value() === "whole"
    if (!whole || !corners.hidden) return
    stopPicks()
    first.write(whole.min)
    second.write(whole.max)
  }
  function show() {
    const whole = editor.picture()?.bounds
    first.pick.control.hidden = second.pick.control.hidden = !whole
    if (!whole) {
      extent = undefined
      chooser.replaceChildren()
    } else if (!extent) {
      extent = choice(
        l10n.t("Range"),
        [
          ["whole", l10n.t("Whole schematic")],
          ["custom", l10n.t("Custom")],
        ],
        isWhole(first.read(), second.read(), whole) ? "whole" : "custom",
      )
      extent.element.addEventListener("change", follow)
      chooser.replaceChildren(extent.element)
    }
    follow()
  }
  const read = () => boxBetween(first.read(), second.read())
  function frame() {
    const box = read()
    // A corner is not a position while its author is still typing it.
    editor.picture()?.frame(isPosition(box.min) && isPosition(box.max) ? box : undefined)
  }
  show()
  element.addEventListener("input", frame)
  return {
    element,
    read,
    frame,
    leavePicture() {
      stopPicks()
      editor.picture()?.frame()
    },
    refresh() {
      show()
      frame()
    },
  }
}

/** A number the file may leave out. The placeholder is its default. */
function optional(value: unknown, min: number, max: number, usual: number) {
  const node = numeric(readAs(isNumber, value), min, max, false)
  node.placeholder = String(usual)
  return node
}

const isUnusual = ({ value, placeholder }: HTMLInputElement) =>
  value !== "" && value !== placeholder

function writeOptional(draft: Config, key: string, control: HTMLInputElement) {
  if (control.value) draft[key] = control.valueAsNumber
  else delete draft[key]
}

interface Setting {
  label: string
  /** All modes unless given. */
  modes?: Mode[]
  fields: HTMLElement[]
  /** Whether the form holds something else than the default. */
  unusual: () => boolean
}

function editSettings(editor: Editor) {
  const { data } = editor
  const ids = Object.keys(record(data.actions))
  const mode = choice<Mode>(
    l10n.t("Mode"),
    [
      ["live", titles.live, l10n.t("Readers play freely. There can be no presentation.")],
      ["explore", titles.explore, l10n.t("Tries every action in every settled state.")],
      ["manual", titles.manual, l10n.t("You define what each click leads to.")],
    ],
    modeOf(data),
  )
  const range = rangeFields(editor)
  const root = input(readAs(isText, data.defaultRoot) ?? "cold")
  const nodes = isRecord(data.nodes) ? data.nodes : undefined
  const start = nodes && select(startStates(nodes), data.defaultRoot)
  const first = select(ids, ids[0])
  const seed = optional(data.seed, 0, 2 ** 31 - 1, 0)
  const explore = record(data.explore)
  const subset = Array.isArray(explore.actions) ? explore.actions.filter(isText) : undefined
  const malformed =
    data.explore !== undefined &&
    (!isRecord(data.explore) ||
      (explore.actions !== undefined &&
        !(Array.isArray(explore.actions) && explore.actions.every(isText))))
  const restrict = check(l10n.t("Only explore selected actions"), Boolean(subset))
  const listed = [...new Set([...ids, ...(subset ?? [])])]
  const actions = listed.map((key) =>
    check(
      ids.includes(key) ? key : l10n.t("{0} · No such action", key),
      subset?.includes(key) ?? true,
    ),
  )
  const choices = dependent(restrict.control, () =>
    restrict.control.checked ? actions.map((action) => action.element) : [],
  )
  const seeds = numeric(readAs(isNumber, explore.seeds) ?? 1, 1, 8)
  const samples = optional(data.randomSamples, 1, 16, 4)
  const randomness = select(
    [
      ["enumerate", l10n.t("Enumerate outcomes")],
      ["seeds", l10n.t("Seeded runs")],
    ],
    explore.seeds === undefined ? "enumerate" : "seeds",
  )
  const count = dependent(randomness, () => [
    randomness.value === "seeds"
      ? field(l10n.t("Seeds"), seeds)
      : field(l10n.t("Samples"), samples),
  ])
  const offset = coordinates(l10n.t("Placement offset"), data.placementOffset)
  const light = optional(data.lightLevel, 0, 15, 15)
  const work = optional(data.frameWorkLimit, 1, 1_048_576, 32_768)

  const settings: Setting[] = [
    {
      label: l10n.t("Starting state"),
      modes: start ? ["explore"] : ["explore", "manual"],
      fields: [field(l10n.t("Starting state"), root)],
      unusual: () => root.value !== "cold",
    },
    {
      label: l10n.t("Random seed"),
      modes: ["live"],
      fields: [field(l10n.t("Random seed"), seed)],
      unusual: () => isUnusual(seed),
    },
    {
      label: l10n.t("Randomness"),
      modes: ["explore"],
      fields: [group(field(l10n.t("Randomness"), randomness), count)],
      unusual: () => randomness.value === "seeds" || isUnusual(samples),
    },
    {
      label: l10n.t("Explored actions"),
      modes: ["explore"],
      fields: [restrict.element, choices],
      unusual: () => restrict.control.checked,
    },
    {
      label: l10n.t("Placement offset"),
      fields: [offset.row, hint(l10n.t("Moves the range and the actions together."))],
      unusual: () => offset.read().some(Boolean),
    },
    {
      label: l10n.t("Light level"),
      fields: [field(l10n.t("Light level"), light)],
      unusual: () => isUnusual(light),
    },
    {
      label: l10n.t("Work per tick"),
      fields: [field(l10n.t("Work per tick"), work)],
      unusual: () => isUnusual(work),
    },
  ]
  if (start) {
    settings.unshift({
      label: l10n.t("Starting state"),
      modes: ["manual"],
      fields: [field(l10n.t("Starting state"), start)],
      unusual: () => start.value !== "cold",
    })
  }
  const advanced = disclosure()
  const available = () =>
    settings.filter(({ modes }) => modes === undefined || modes.includes(mode.value()))
  function summarize() {
    const names = available().flatMap(({ label, unusual }) => (unusual() ? [label] : []))
    advanced.summary.textContent = names.length
      ? l10n.t("Advanced · Changed: {0}", names.join(", "))
      : l10n.t("Advanced")
  }
  advanced.content.addEventListener("input", summarize)

  const confirm = check(l10n.t("Replace the incompatible settings listed above"))
  confirm.control.required = true
  const main = el("div", "mt-stack")
  function showMode() {
    const current = mode.value()
    const fields: HTMLElement[] = []
    if (current === "manual" && data.nodes === undefined) {
      fields.push(
        field(l10n.t("First action"), first),
        hint(
          l10n.t("The flow starts with this one click, which leads to the end. Change it in Flow."),
        ),
      )
    } else if (current === "manual" && !nodes) {
      fields.push(el("p", "mt-warning", fixInSource("nodes", "an object")))
    }
    const replaced = incompatibleKeys(data, current)
    if (current === "explore" && malformed) replaced.push("explore")
    if (replaced.length) {
      confirm.control.checked = false
      fields.push(
        el(
          "p",
          "mt-warning",
          l10n.t(
            "This replaces {0} in the file. Use Undo to restore the previous configuration.",
            replaced.join(", "),
          ),
        ),
        confirm.element,
      )
    }
    main.replaceChildren(...fields)
    advanced.content.replaceChildren(...available().flatMap((setting) => setting.fields))
    if ([...advanced.content.querySelectorAll("input")].some(({ validity }) => !validity.valid)) {
      advanced.element.open = true
    }
    summarize()
  }
  showMode()

  const { min, max } = record(data.bounds)
  const hidden = advancedFaults(data)
  if (hidden.length) advanced.element.open = true
  const problems = [...modeFaults(data), ...hidden]
  if (!isPosition(min) || !isPosition(max)) problems.unshift(describeRange(data.bounds))
  const fields = [mode.element, main, range.element, advanced.element]
  if (problems.length) fields.unshift(el("p", "mt-warning", problems.join("\n")))

  function save(draft: Config) {
    const current = mode.value()
    if (current === "live") {
      setMode(draft, { mode: current })
      writeOptional(draft, "seed", seed)
    } else if (current === "explore") {
      if (!isRecord(draft.explore)) delete draft.explore
      setMode(draft, { mode: current, root: root.value })
      const options = object(draft.explore)
      if (restrict.control.checked) {
        const kept = new Set(listed.filter((_, index) => actions[index].control.checked))
        // The file's order comes first, so that an untouched list stays as it is.
        options.actions = [...new Set([...(subset ?? []), ...listed])].filter((id) => kept.has(id))
      } else delete options.actions
      if (randomness.value === "seeds") {
        delete options.enumerate
        delete draft.randomSamples
        options.seeds = seeds.valueAsNumber
      } else {
        delete options.seeds
        if (options.enumerate !== undefined) options.enumerate = true
        writeOptional(draft, "randomSamples", samples)
      }
    } else {
      const state = (start ?? root).value
      if (!state) {
        advanced.element.open = true
        throw new Error(
          l10n.t(
            "No state in the flow waits for a click yet. The simulation can only start there.",
          ),
        )
      }
      setMode(draft, { mode: current, root: state, firstAction: first.value || undefined })
    }
    draft.bounds = Object.assign(record(draft.bounds), range.read())
    const shift = offset.read()
    if (draft.placementOffset !== undefined || shift.some(Boolean)) draft.placementOffset = shift
    writeOptional(draft, "lightLevel", light)
    writeOptional(draft, "frameWorkLimit", work)
    return place
  }
  const opened = editor.edit({
    place: () => place,
    title: l10n.t("Simulation settings"),
    fields,
    save,
    conflict(now) {
      if (keys.every((key) => same(data[key], now.data[key]))) return undefined
      return {
        notice: l10n.t(
          "The simulation settings changed outside this form. Overwrite applies this form’s values and removes the settings its mode cannot use.",
        ),
        reopen: () => editSettings(now),
      }
    },
    leavePicture: range.leavePicture,
    refresh: range.refresh,
  })
  if (opened) range.frame()
}

export function settingsSection(editor: Editor) {
  const { data } = editor
  const box = section(place.list, l10n.t("Simulation settings"))
  const lines = [
    describeRange(data.bounds, editor.picture()?.bounds),
    ...modeFaults(data),
    ...advancedFaults(data),
  ]
  const row = item(titles[modeOf(data)], lines.join("\n"), [
    button(l10n.t("Edit"), () => editSettings(editor)),
  ])
  box.append(...listRows(editor, place.list, [[place.key, row]]))
  return box
}

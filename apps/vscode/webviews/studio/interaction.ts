import {
  type ActionFields,
  addAction,
  incompatibleKeys,
  type Mode,
  modeOf,
  removeAction,
  setMode,
  updateAction,
} from "@gtmc/microtiming/edit"
import { ACTION_TYPES, isRecord, MAX_EDGE_GT } from "@gtmc/microtiming/wire"

import {
  actionType,
  type Config,
  object,
  position,
  putNode,
  removeNode,
  type Transition,
} from "./document"
import {
  button,
  check,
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

const titles = {
  live: "Live",
  explore: "Graph · Explore automatically",
  manual: "Graph · Manual transitions",
}

function editMode(editor: Editor, ids: string[]) {
  const { data } = editor
  const mode = select(Object.entries(titles), modeOf(data))
  const chosen = (): Mode =>
    mode.value === "live" || mode.value === "manual" ? mode.value : "explore"
  const seed = numeric(data.seed, 0, 2 ** 31 - 1, false)
  seed.placeholder = "0"
  const root = input(data.defaultRoot ?? "cold")
  const first = select(ids, ids[0])
  const nodes = isRecord(data.nodes) ? data.nodes : undefined
  const roots =
    nodes && Object.keys(nodes).filter((key) => isRecord(nodes[key]) && isRecord(nodes[key].on))
  const start = roots ? select(roots, data.defaultRoot) : root
  const explore = isRecord(data.explore) ? data.explore : {}
  const subset = Array.isArray(explore.actions) ? explore.actions : undefined
  const restrict = check("Only explore selected actions", Boolean(subset))
  const actions = ids.map((key) => check(key, subset?.includes(key) ?? true))
  const choices = dependent(restrict.control, () =>
    restrict.control.checked ? actions.map((action) => action.element) : [],
  )
  const seeds = numeric(explore.seeds ?? 1, 1, 8)
  const samples = numeric(data.randomSamples, 1, 16, false)
  samples.placeholder = "4"
  const randomness = select(
    [
      ["enumerate", "Enumerate outcomes"],
      ["seeds", "Seeded runs"],
    ],
    explore.seeds === undefined ? "enumerate" : "seeds",
  )
  const count = dependent(randomness, () => [
    randomness.value === "seeds" ? field("Seeds", seeds) : field("Samples", samples),
  ])
  const confirm = check("Replace the incompatible settings listed above")
  confirm.control.required = true
  const fields = dependent(mode, () => {
    const current = chosen()
    let result: HTMLElement[]
    if (current === "live") {
      result = [
        hint("Simulate freely without a branch graph. Presentation files require graph mode."),
        field("Random seed", seed),
      ]
    } else if (current === "explore") {
      result = [
        hint("Try each available action in every settled state."),
        field("Starting node", root),
        restrict.element,
        choices,
        group(field("Randomness", randomness), count),
      ]
    } else {
      result = [field("Starting node", start)]
      if (!nodes) {
        result.push(
          field("First action", first),
          hint(
            "Start with one transition to a stop node. Edit its target and duration in Transitions.",
          ),
        )
      }
    }
    const keys = incompatibleKeys(data, current)
    if (keys.length) {
      confirm.control.checked = false
      result.push(
        el(
          "p",
          "mt-warning",
          `This replaces ${keys.join(", ")} in the file. Use Undo to restore the previous configuration.`,
        ),
        confirm.element,
      )
    }
    return result
  })
  editor.edit("Simulation mode", [field("Mode", mode), fields], (draft) => {
    const current = chosen()
    if (current === "live") {
      setMode(draft, { mode: current })
      if (seed.value) draft.seed = seed.valueAsNumber
      else delete draft.seed
    } else if (current === "explore") {
      setMode(draft, { mode: current, root: root.value })
      const options = object(draft.explore)
      if (restrict.control.checked) {
        options.actions = ids.filter((_, index) => actions[index].control.checked)
      } else delete options.actions
      if (randomness.value === "seeds") {
        delete options.enumerate
        delete draft.randomSamples
        options.seeds = seeds.valueAsNumber
      } else {
        delete options.seeds
        if (samples.value) draft.randomSamples = samples.valueAsNumber
        else delete draft.randomSamples
      }
    } else {
      setMode(draft, {
        mode: current,
        root: start.value,
        firstAction: first.value || undefined,
      })
    }
  })
}

function editBounds(editor: Editor) {
  const { data, selected } = editor
  const bounds = object(data.bounds)
  const min = coordinates("Minimum · inclusive", bounds.min, selected)
  const max = coordinates("Maximum · inclusive", bounds.max, selected)
  const offset = coordinates("Placement offset", data.placementOffset ?? [0, 0, 0])
  const light = numeric(data.lightLevel, 0, 15, false)
  light.placeholder = "15"
  const work = numeric(data.frameWorkLimit, 1, 1_048_576, false)
  work.placeholder = "32768"
  editor.edit(
    "Simulation domain",
    [
      hint("Use schematic coordinates. The offset applies to bounds and actions together."),
      min.row,
      max.row,
      offset.row,
      group(field("Light level", light), field("Work per tick", work)),
    ],
    (draft) => {
      const area = object(draft.bounds)
      area.min = min.read()
      area.max = max.read()
      const shift = offset.read()
      if (draft.placementOffset !== undefined || shift.some(Boolean)) draft.placementOffset = shift
      if (light.value) draft.lightLevel = light.valueAsNumber
      else delete draft.lightLevel
      if (work.value) draft.frameWorkLimit = work.valueAsNumber
      else delete draft.frameWorkLimit
    },
  )
}

function editAction(editor: Editor, previous?: string) {
  const { data, selected } = editor
  const pick = selected?.()
  const action = previous === undefined ? {} : object(object(data.actions)[previous])
  const id = input(previous)
  id.maxLength = 48
  id.placeholder = "e.g. reset"
  const type = select(ACTION_TYPES, action.type ?? (pick && actionType(pick.block)))
  const half = select([["", "Both halves"], "lower", "upper"], action.half)
  const cut = check("Leave pressed when only the release tick remains", action.cutUnpress === true)
  const options = dependent(type, () => {
    if (type.value === "door") return [field("Door half", half)]
    return type.value === "button" ? [cut.element] : []
  })
  const at = coordinates(
    "Target block",
    action.at ?? pick?.pos ?? object(data.bounds).min,
    selected,
    (block) => {
      const inferred = actionType(block)
      if (inferred) {
        type.value = inferred
        type.dispatchEvent(new Event("change"))
      }
    },
  )
  editor.edit(
    previous ? `Edit ${previous}` : "Add action",
    [
      group(field("Action ID", id), field("Block type", type)),
      options,
      at.row,
      hint(
        "Use the lower block of a door. Renaming updates this file’s transitions, not separate presentation files.",
      ),
    ],
    (draft) => {
      // The options are ACTION_TYPES in order, so the index gives the typed value.
      const kind = ACTION_TYPES[type.selectedIndex]
      const target = at.read()
      let fields: ActionFields
      if (kind === "button") {
        fields = { type: kind, at: target, cutUnpress: cut.control.checked || undefined }
      } else if (kind === "door") {
        const side = half.value
        fields = {
          type: kind,
          at: target,
          half: side === "lower" || side === "upper" ? side : undefined,
        }
      } else fields = { type: kind, at: target }
      if (previous === undefined) addAction(draft, id.value, fields)
      else updateAction(draft, previous, id.value, fields)
    },
  )
}

function editNode(editor: Editor, ids: string[], previous?: string) {
  const { data } = editor
  const nodes = object(data.nodes)
  const node = previous === undefined ? {} : object(nodes[previous])
  const name = input(previous)
  name.maxLength = 128
  const policy = select(
    [
      ["on", "On action"],
      ["next", "After a delay"],
      ["stop", "Stop"],
    ],
    node.on ? "on" : node.next ? "next" : "stop",
  )
  policy.disabled = previous === data.defaultRoot
  const targets = Object.keys(nodes)
  if (!previous) targets.push("")
  const targetOptions: [string, string][] = targets.map((key) => [key, key || "This node"])
  const next = isRecord(node.next) ? node.next : {}
  const to = select(targetOptions, next.to)
  const ticks = numeric(next.ticks ?? 1, 1, MAX_EDGE_GT)
  const transitions = el("div", "mt-stack")
  const rows = new Map<HTMLElement, () => Transition>()
  const add = button("Add transition", () => append())
  function append(from?: string, edge: Config = {}) {
    const used = new Set(Array.from(rows.values(), (read) => read().action))
    const action = select(ids, from ?? ids.find((id) => !used.has(id)))
    const target = select(targetOptions, edge.to)
    const duration = numeric(edge.ticks === "quiet" ? "" : edge.ticks, 0, MAX_EDGE_GT, false)
    duration.placeholder = "Until quiet"
    const row = el(
      "div",
      "mt-transition",
      group(field("Action", action), field("Go to", target)),
      group(
        field("Game ticks", duration),
        button(
          "Remove",
          () => {
            row.remove()
            rows.delete(row)
            add.disabled = false
          },
          "mt-danger",
        ),
      ),
    )
    rows.set(row, () => ({
      from,
      action: action.value,
      to: target.value || name.value,
      ticks: duration.value
        ? duration.valueAsNumber
        : edge.ticks === undefined
          ? undefined
          : "quiet",
    }))
    transitions.append(row)
    add.disabled = rows.size >= ids.length
  }
  if (isRecord(node.on)) {
    for (const [action, edge] of Object.entries(node.on)) append(action, object(edge))
  }
  const options = dependent(policy, () => {
    if (policy.value === "stop") return [hint("Playback ends when it reaches this node.")]
    if (policy.value === "next") return [group(field("Go to", to), field("Game ticks", ticks))]
    if (rows.size === 0 && ids.length) append()
    return [
      hint("Leave game ticks blank to run until quiet. Enter 0 for just the click."),
      transitions,
      tools(add),
    ]
  })
  editor.edit(
    previous ? `Edit ${previous}` : "Add node",
    [group(field("Node name", name), field("Policy", policy)), options],
    (draft) => {
      if (policy.value === "on") {
        if (!rows.size) throw new Error("Add a transition or change the policy to Stop.")
        putNode(
          draft,
          previous,
          name.value,
          "on",
          Array.from(rows.values(), (read) => read()),
        )
      } else if (policy.value === "next") {
        putNode(draft, previous, name.value, "next", [
          { action: "", to: to.value || name.value, ticks: ticks.valueAsNumber },
        ])
      } else putNode(draft, previous, name.value, "stop", [])
    },
  )
}

export function interaction(editor: Editor) {
  const { data, change } = editor
  const actions = isRecord(data.actions) ? data.actions : {}
  const ids = Object.keys(actions)
  const current = modeOf(data)
  const settings = section(
    "Simulation",
    button("Change mode", () => editMode(editor, ids)),
  )
  const bounds = object(data.bounds)
  settings.append(
    item(
      titles[current],
      `${position(bounds.min).join(", ")} → ${position(bounds.max).join(", ")}`,
      button("Bounds", () => editBounds(editor)),
    ),
  )
  const list = section(
    "Actions",
    button("Add action", () => editAction(editor), "mt-primary"),
  )
  if (!ids.length) {
    list.append(
      hint(
        "Select an interactive block in the schematic or enter its coordinates when adding an action.",
      ),
    )
  }
  for (const [id, value] of Object.entries(actions)) {
    const action = object(value)
    list.append(
      item(
        id,
        `${action.type} · ${position(action.at).join(", ")}`,
        button("Edit", () => editAction(editor, id)),
        button("Remove", () => change((draft) => removeAction(draft, id)), "mt-danger"),
      ),
    )
  }
  if (!isRecord(data.nodes)) return [settings, list]
  const graph = section(
    "Transitions",
    button("Add node", () => editNode(editor, ids)),
  )
  for (const [key, value] of Object.entries(data.nodes)) {
    const node = object(value)
    const lines: string[] = []
    if (isRecord(node.on)) {
      for (const [action, raw] of Object.entries(node.on)) {
        const edge = object(raw)
        lines.push(
          `${action} → ${edge.to} · ${typeof edge.ticks === "number" ? `${edge.ticks} gt` : "until quiet"}`,
        )
      }
    } else if (isRecord(node.next)) lines.push(`Next → ${node.next.to} · ${node.next.ticks} gt`)
    else lines.push("Stop")
    const label = key === data.defaultRoot ? `${key} · Start` : key
    graph.append(
      item(
        label,
        lines.join("\n"),
        button("Edit", () => editNode(editor, ids, key)),
        button("Remove", () => change((draft) => removeNode(draft, key)), "mt-danger"),
      ),
    )
  }
  return [settings, list, graph]
}

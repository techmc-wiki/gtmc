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
import { ACTION_TYPES, isActionType, isRecord, MAX_EDGE_GT } from "@gtmc/microtiming/wire"

import {
  type ActionTarget,
  actionType,
  type Config,
  fault,
  faults,
  fixInSource,
  freeActionId,
  isNumber,
  isPosition,
  isText,
  object,
  putNode,
  readAs,
  record,
  removeNode,
  same,
  shown,
  shownPosition,
  shownTicks,
  type Transition,
} from "./document"
import {
  button,
  check,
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

/** Keeps a deleted entry selectable, so that editing its neighbours cannot change it. */
function withCurrent(names: string[], current: unknown): string[] {
  return isText(current) && current && !names.includes(current) ? [...names, current] : names
}

/** Compares an action or node with the entry its form was opened on. */
function entryConflict(
  id: string,
  opened: Config,
  table: unknown,
  describe: (entry: unknown) => string,
  editable: (entry: unknown) => boolean,
  reopen: () => void,
): Conflict | undefined {
  const entries = record(table)
  if (!Object.hasOwn(entries, id)) {
    return {
      notice: `“${id}” was renamed or removed outside this form. Overwrite adds it again.`,
    }
  }
  const entry = entries[id]
  if (same(entry, opened)) return undefined
  return {
    notice: `“${id}” changed outside this form. It is now:\n${describe(entry)}\nOverwrite replaces it.`,
    reopen: editable(entry) ? reopen : undefined,
  }
}

/** The entry a form updates, made an object, or undefined when the form has to add one. */
function entryToUpdate(table: unknown, id?: string): string | undefined {
  const entries = record(table)
  if (id === undefined || !Object.hasOwn(entries, id)) return undefined
  entries[id] = record(entries[id])
  return id
}

function differs(before: Config, now: Config, keys: string[]) {
  return keys.some((key) => !same(before[key], now[key]))
}

function editMode(editor: Editor) {
  const { data } = editor
  const ids = Object.keys(record(data.actions))
  const mode = select(Object.entries(titles), modeOf(data))
  const chosen = (): Mode =>
    mode.value === "live" || mode.value === "manual" ? mode.value : "explore"
  const seed = numeric(readAs(isNumber, data.seed), 0, 2 ** 31 - 1, false)
  seed.placeholder = "0"
  const root = input(readAs(isText, data.defaultRoot) ?? "cold")
  const first = select(ids, ids[0])
  const nodes = isRecord(data.nodes) ? data.nodes : undefined
  const roots =
    nodes && Object.keys(nodes).filter((key) => isRecord(nodes[key]) && isRecord(nodes[key].on))
  const start = roots ? select(roots, data.defaultRoot) : root
  const explore = record(data.explore)
  const subset = Array.isArray(explore.actions) ? explore.actions.filter(isText) : undefined
  const malformed =
    data.explore !== undefined &&
    (!isRecord(data.explore) ||
      (explore.actions !== undefined &&
        !(Array.isArray(explore.actions) && explore.actions.every(isText))))
  const restrict = check("Only explore selected actions", Boolean(subset))
  const listed = [...new Set([...ids, ...(subset ?? [])])]
  const actions = listed.map((key) =>
    check(ids.includes(key) ? key : `${key} · No such action`, subset?.includes(key) ?? true),
  )
  const choices = dependent(restrict.control, () =>
    restrict.control.checked ? actions.map((action) => action.element) : [],
  )
  const seeds = numeric(readAs(isNumber, explore.seeds) ?? 1, 1, 8)
  const samples = numeric(readAs(isNumber, data.randomSamples), 1, 16, false)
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
      if (data.nodes === undefined) {
        result.push(
          field("First action", first),
          hint(
            "Start with one transition to a stop node. Edit its target and duration in Transitions.",
          ),
        )
      } else if (!nodes) {
        result.push(el("p", "mt-warning", fixInSource("nodes", "an object")))
      }
    }
    const keys = incompatibleKeys(data, current)
    if (current === "explore" && malformed) keys.push("explore")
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
  const save = (draft: Config) => {
    const current = chosen()
    if (current === "live") {
      setMode(draft, { mode: current })
      if (seed.value) draft.seed = seed.valueAsNumber
      else delete draft.seed
    } else if (current === "explore") {
      if (!isRecord(draft.explore)) delete draft.explore
      setMode(draft, { mode: current, root: root.value })
      const options = object(draft.explore)
      if (restrict.control.checked) {
        options.actions = listed.filter((_, index) => actions[index].control.checked)
      } else delete options.actions
      if (randomness.value === "seeds") {
        delete options.enumerate
        delete draft.randomSamples
        options.seeds = seeds.valueAsNumber
      } else {
        delete options.seeds
        if (options.enumerate !== undefined) options.enumerate = true
        if (samples.value) draft.randomSamples = samples.valueAsNumber
        else delete draft.randomSamples
      }
    } else {
      if (!start.value) throw new Error("Give a node the On action policy first.")
      setMode(draft, {
        mode: current,
        root: start.value,
        firstAction: first.value || undefined,
      })
    }
  }
  editor.edit("Simulation mode", [field("Mode", mode), fields], save, (now) => {
    const keys = ["mode", "defaultRoot", "seed", "randomSamples", "explore", "nodes"]
    if (!differs(data, now.data, keys)) return undefined
    return {
      notice:
        "The simulation mode or its settings changed outside this form. Overwrite applies this mode and removes the settings it cannot use.",
      reopen: () => editMode(now),
    }
  })
}

function editBounds(editor: Editor) {
  const { data, selected } = editor
  const bounds = record(data.bounds)
  const min = coordinates("Minimum · inclusive", bounds.min, selected)
  const max = coordinates("Maximum · inclusive", bounds.max, selected)
  const offset = coordinates("Placement offset", data.placementOffset)
  const light = numeric(readAs(isNumber, data.lightLevel), 0, 15, false)
  light.placeholder = "15"
  const work = numeric(readAs(isNumber, data.frameWorkLimit), 1, 1_048_576, false)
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
      const area = record(draft.bounds)
      area.min = min.read()
      area.max = max.read()
      draft.bounds = area
      const shift = offset.read()
      if (draft.placementOffset !== undefined || shift.some(Boolean)) draft.placementOffset = shift
      if (light.value) draft.lightLevel = light.valueAsNumber
      else delete draft.lightLevel
      if (work.value) draft.frameWorkLimit = work.valueAsNumber
      else delete draft.frameWorkLimit
    },
    (now) => {
      const keys = ["bounds", "placementOffset", "lightLevel", "frameWorkLimit"]
      if (!differs(data, now.data, keys)) return undefined
      return {
        notice:
          "These settings changed outside this form. Overwrite replaces them with this form’s values.",
        reopen: () => editBounds(now),
      }
    },
  )
}

/** Edits `previous`, or adds an action. A `target` fills in the new action's block and a free ID. */
export function editAction(editor: Editor, previous?: string, target?: ActionTarget) {
  const { data, selected } = editor
  const pick = selected()
  const action: Config =
    previous === undefined ? { ...target } : record(record(data.actions)[previous])
  const id = input(previous ?? (target && freeActionId(data, target.type)))
  id.maxLength = 48
  id.placeholder = "e.g. reset"
  const type = select(
    ACTION_TYPES,
    readAs(isActionType, action.type) ?? (pick && actionType(pick.block)),
  )
  const half = select([["", "Both halves"], "lower", "upper"], action.half)
  const cut = check("Leave pressed when only the release tick remains", action.cutUnpress === true)
  const options = dependent(type, () => {
    if (type.value === "door") return [field("Door half", half)]
    return type.value === "button" ? [cut.element] : []
  })
  const at = coordinates(
    "Target block",
    readAs(isPosition, action.at) ?? pick?.pos ?? record(data.bounds).min,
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
    previous === undefined ? "Add action" : `Edit ${previous}`,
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
      const position = at.read()
      let fields: ActionFields
      if (kind === "button") {
        fields = { type: kind, at: position, cutUnpress: cut.control.checked || undefined }
      } else if (kind === "door") {
        const side = half.value
        fields = {
          type: kind,
          at: position,
          half: side === "lower" || side === "upper" ? side : undefined,
        }
      } else fields = { type: kind, at: position }
      const entry = entryToUpdate(draft.actions, previous)
      if (entry === undefined) addAction(draft, id.value, fields)
      else updateAction(draft, entry, id.value, fields)
    },
    (now) =>
      previous === undefined
        ? undefined
        : entryConflict(previous, action, now.data.actions, describeAction, isRecord, () =>
            editAction(now, previous),
          ),
  )
}

function transitionsOf(data: Config, id: string) {
  return Object.entries(record(data.nodes)).flatMap(([name, node]) => {
    const on = record(record(node).on)
    return Object.hasOwn(on, id) ? [`${name} → ${shown("Target", record(on[id]).to, isText)}`] : []
  })
}

/** Removing an action can take transitions, and even the whole graph, with it. */
function confirmRemoval(editor: Editor, id: string) {
  const { data } = editor
  const save = (draft: Config) => removeAction(draft, id)
  const after = structuredClone(data)
  save(after)
  const outcome =
    after.nodes === undefined
      ? "The starting node has no other transition. All transitions are removed and the file switches to automatic exploration."
      : "A node left without transitions becomes a stop node."
  const lines = ["This also removes these transitions:", ...transitionsOf(data, id), outcome]
  editor.edit(`Remove ${id}`, [el("p", "mt-warning", lines.join("\n"))], save, (now) =>
    same(data.nodes, now.data.nodes) && same(data.defaultRoot, now.data.defaultRoot)
      ? undefined
      : {
          notice: "The transitions changed outside this form. Reopen to see what is removed now.",
          reopen: Object.hasOwn(record(now.data.actions), id)
            ? () => confirmRemoval(now, id)
            : undefined,
        },
  )
}

function editNode(editor: Editor, previous?: string) {
  const { data } = editor
  const ids = Object.keys(record(data.actions))
  const nodes = record(data.nodes)
  const node = previous === undefined ? {} : record(nodes[previous])
  const name = input(previous)
  name.maxLength = 128
  const policy = select(
    [
      ["on", "On action"],
      ["next", "After a delay"],
      ["stop", "Stop"],
    ],
    node.on !== undefined ? "on" : node.next !== undefined ? "next" : "stop",
  )
  // The starting node needs transitions. Leave the policy open while it has another one.
  policy.disabled = previous === data.defaultRoot && policy.value === "on"
  const targets = Object.keys(nodes)
  if (previous === undefined) targets.push("")
  const targetOptions = (current: unknown) =>
    withCurrent(targets, current).map((key): [string, string] => [key, key || "This node"])
  const next = record(node.next)
  const to = select(targetOptions(next.to), next.to)
  const ticks = numeric(readAs(isNumber, next.ticks) ?? 1, 1, MAX_EDGE_GT)
  // A target naming this node follows its new name, even when Overwrite has to add the node again.
  const goTo = ({ value }: HTMLSelectElement) => (value && value !== previous ? value : name.value)
  const transitions = el("div", "mt-stack")
  const rows = new Map<HTMLElement, () => Transition>()
  const add = button("Add transition", () => append())
  const limit = () => {
    add.disabled = rows.size >= ids.length
  }
  limit()
  function append(from?: string, edge: Config = {}) {
    const used = new Set(Array.from(rows.values(), (read) => read().action))
    const action = select(withCurrent(ids, from), from ?? ids.find((id) => !used.has(id)))
    const target = select(targetOptions(edge.to), edge.to)
    const duration = numeric(readAs(isNumber, edge.ticks), 0, MAX_EDGE_GT, false)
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
            limit()
          },
          "mt-danger",
        ),
      ),
    )
    rows.set(row, () => ({
      from,
      action: action.value,
      to: goTo(target),
      ticks: duration.value
        ? duration.valueAsNumber
        : edge.ticks === undefined
          ? undefined
          : "quiet",
    }))
    transitions.append(row)
    limit()
  }
  for (const [action, edge] of Object.entries(record(node.on))) append(action, record(edge))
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
    previous === undefined ? "Add node" : `Edit ${previous}`,
    [group(field("Node name", name), field("Policy", policy)), options],
    (draft) => {
      const entry = entryToUpdate(draft.nodes, previous)
      if (policy.value === "on") {
        if (!rows.size) throw new Error("Add a transition or change the policy to Stop.")
        putNode(
          draft,
          entry,
          name.value,
          "on",
          Array.from(rows.values(), (read) => read()),
        )
      } else if (policy.value === "next") {
        putNode(draft, entry, name.value, "next", [
          { action: "", to: goTo(to), ticks: ticks.valueAsNumber },
        ])
      } else putNode(draft, entry, name.value, "stop", [])
    },
    (now) =>
      previous === undefined
        ? undefined
        : entryConflict(previous, node, now.data.nodes, describeNode, isEditableNode, () =>
            editNode(now, previous),
          ),
  )
}

function describeAction(action: unknown) {
  if (!isRecord(action)) return fault("Action", action)
  return [
    shown("Type", action.type, isActionType),
    shownPosition("Position", action.at),
    ...faults([
      ["Door half", action.half, (value) => value === "lower" || value === "upper"],
      ["Leave pressed", action.cutUnpress, (value) => value === true],
    ]),
  ].join(" · ")
}

function describeEdge(label: string, value: unknown, duration: (ticks: unknown) => string) {
  if (!isRecord(value)) return `${label} → ${fault("Transition", value)}`
  return `${label} → ${shown("Target", value.to, isText)} · ${duration(value.ticks)}`
}

/** A form edits one policy, so it would drop the others. */
function isEditableNode(node: unknown) {
  return (
    isRecord(node) &&
    ["on", "next", "stop"].filter((policy) => node[policy] !== undefined).length < 2
  )
}

function describeNode(node: unknown) {
  if (!isRecord(node)) return fault("Node", node)
  const edges = Object.entries(record(node.on))
  const lines = edges.map(([action, edge]) =>
    describeEdge(action, edge, (ticks) =>
      ticks === undefined || ticks === "quiet" ? "until quiet" : shownTicks(ticks),
    ),
  )
  if (node.on !== undefined && !edges.length) lines.push(fault("Transitions", node.on))
  if (node.next !== undefined) lines.push(describeEdge("Next", node.next, shownTicks))
  if (node.stop !== undefined) lines.push(node.stop === true ? "Stop" : fault("Stop", node.stop))
  return lines.length ? lines.join("\n") : fault("Policy", undefined)
}

function describeSettings(data: Config, current: Mode, ids: string[]) {
  const { bounds } = data
  const explore = record(data.explore)
  const lines = [
    isRecord(bounds)
      ? `${shownPosition("Minimum", bounds.min)} → ${shownPosition("Maximum", bounds.max)}`
      : fault("Bounds", bounds),
    ...faults([
      ["Placement offset", data.placementOffset, isPosition],
      ["Light level", data.lightLevel, isNumber],
      ["Work per tick", data.frameWorkLimit, isNumber],
      ["Mode", data.mode, (value) => value === "graph" || value === "live"],
      ["Random seed", data.seed, isNumber],
      ["Explore settings", data.explore, isRecord],
      [
        "Explored actions",
        explore.actions,
        (value) => Array.isArray(value) && value.every((id) => ids.includes(id)),
      ],
      ["Enumerate outcomes", explore.enumerate, (value) => value === true],
      ["Seeds", explore.seeds, isNumber],
      ["Samples", data.randomSamples, isNumber],
    ]),
  ]
  // Live mode ignores the starting node.
  if (current !== "live" && !isText(data.defaultRoot)) {
    lines.push(fault("Starting node", data.defaultRoot))
  }
  if (current === "explore" && data.explore === undefined) {
    lines.push(fault("Explore settings", undefined))
  }
  return lines.join("\n")
}

export function interaction(editor: Editor) {
  const { data, change } = editor
  const actions = record(data.actions)
  const ids = Object.keys(actions)
  const current = modeOf(data)
  const settings = section(
    "Simulation",
    button("Change mode", () => editMode(editor)),
  )
  settings.append(
    item(
      titles[current],
      describeSettings(data, current, ids),
      button("Bounds", () => editBounds(editor)),
    ),
  )
  const add = button("Add action", () => editAction(editor), "mt-primary")
  const list = section("Actions", add)
  if (data.actions !== undefined && !isRecord(data.actions)) {
    add.disabled = true
    list.append(el("p", "mt-warning", fixInSource("actions", "an object")))
  } else if (!ids.length) {
    list.append(
      hint(
        "Select an interactive block in the schematic or enter its coordinates when adding an action.",
      ),
    )
  }
  for (const [id, value] of Object.entries(actions)) {
    const remove = button(
      "Remove",
      () => {
        if (transitionsOf(data, id).length) confirmRemoval(editor, id)
        else change((draft) => removeAction(draft, id))
      },
      "mt-danger",
    )
    const edit = button("Edit", () => editAction(editor, id))
    list.append(item(id, describeAction(value), ...(isRecord(value) ? [edit, remove] : [remove])))
  }
  if (data.nodes === undefined) return [settings, list]
  const addNode = button("Add node", () => editNode(editor))
  const graph = section("Transitions", addNode)
  if (!isRecord(data.nodes)) {
    addNode.disabled = true
    graph.append(el("p", "mt-warning", fixInSource("nodes", "an object")))
  }
  for (const [key, value] of Object.entries(record(data.nodes))) {
    const label = key === data.defaultRoot ? `${key} · Start` : key
    const remove = button("Remove", () => change((draft) => removeNode(draft, key)), "mt-danger")
    const edit = button("Edit", () => editNode(editor, key))
    graph.append(
      item(label, describeNode(value), ...(isEditableNode(value) ? [edit, remove] : [remove])),
    )
  }
  return [settings, list, graph]
}

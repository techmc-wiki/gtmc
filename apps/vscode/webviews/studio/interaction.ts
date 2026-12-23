import { type ActionFields, addAction, removeAction, updateAction } from "@gtmc/microtiming/edit"
import { ACTION_TYPES, isActionType, isRecord, MAX_EDGE_GT, type Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import {
  actionOn,
  type ActionTarget,
  type Config,
  fault,
  faults,
  fixInSource,
  freeActionId,
  isNumber,
  isPosition,
  isText,
  putNode,
  readAs,
  record,
  removeNode,
  same,
  shown,
  shownPosition,
  type Transition,
  typeNames,
} from "./document"
import { settingsSection } from "./settings"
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
  listRows,
  numeric,
  picker,
  section,
  select,
  tools,
} from "./ui"

/** Keeps a deleted entry selectable, so that editing its neighbours cannot change it. */
function withCurrent(names: string[], current: unknown): string[] {
  return isText(current) && current && !names.includes(current) ? [...names, current] : names
}

/** Compares an action or state with the entry its form was opened on. */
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
      notice: l10n.t(
        "“{0}” was renamed or removed outside this form. Overwrite adds it again.",
        id,
      ),
    }
  }
  const entry = entries[id]
  if (same(entry, opened)) return undefined
  return {
    notice: l10n.t(
      "“{0}” changed outside this form. It is now:\n{1}\nOverwrite replaces it.",
      id,
      describe(entry),
    ),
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

function describeBlock({ type, at }: Config) {
  const name = shown(l10n.t("Type"), type, isActionType, (known) => typeNames[known])
  return `${name} · ${shownPosition(l10n.t("Position"), at)}`
}

/** Edits `previous`, or adds an action on `target`. With neither, it asks for a block at once. */
export function editAction(editor: Editor, previous?: string, target?: ActionTarget) {
  const { data } = editor
  const action: Config =
    previous === undefined ? { ...target } : record(record(data.actions)[previous])
  let block: Config = { type: action.type, at: action.at }
  // Reads the fields that stand in for the picture while there is none.
  let typed: (() => Config) | undefined
  let suggested = target ? freeActionId(data, target.type) : ""
  const id = input(previous ?? suggested)
  id.maxLength = 48
  id.placeholder = l10n.t("e.g. reset")
  const renaming = hint("")
  renaming.setAttribute("role", "status")
  id.addEventListener("input", () => {
    renaming.textContent =
      previous === undefined || id.value === previous
        ? ""
        : l10n.t("The flow is updated with the new name. Presentation files are not.")
    editor.mark()
  })
  const half = select(
    [
      ["", l10n.t("Both halves")],
      ["lower", l10n.t("Lower half")],
      ["upper", l10n.t("Upper half")],
    ],
    action.half,
  )
  const cut = check(l10n.t("Stays pressed"), action.cutUnpress === true)
  const options = el("div", "mt-stack")
  const chosen = el("output", "")
  const change = picker(editor, l10n.t("Change block"), (picture) => {
    const resolve = (pos: Pos) => {
      const found = picture.target(pos)
      if (typeof found === "string") return found
      const user = actionOn(editor.current(), found, previous)
      return user === undefined ? found : l10n.t("Already used by {0}", user)
    }
    return {
      prompt: l10n.t("Choose the block for this action"),
      reject(pos) {
        const found = resolve(pos)
        return typeof found === "string" ? found : undefined
      },
      done(pos) {
        const found = resolve(pos)
        if (typeof found !== "string") choose(found)
      },
      cancel: abandon,
    }
  })
  const picked = el(
    "fieldset",
    "mt-position",
    el("legend", "", l10n.t("Block")),
    el("div", "mt-heading", chosen, change.control),
  )
  const source = el("div", "mt-stack")
  source.addEventListener("input", () => {
    if (typed) block = typed()
    showOptions()
  })
  function showOptions() {
    const { type } = typed?.() ?? block
    const fields: HTMLElement[] = []
    if (type === "door") fields.push(field(l10n.t("Which half can be clicked"), half))
    if (type === "button") {
      fields.push(
        cut.element,
        hint(l10n.t("Once the button’s release is the only thing left to happen, it is skipped.")),
      )
    }
    options.replaceChildren(...fields)
  }
  function showBlock() {
    if (editor.picture()) {
      typed = undefined
      chosen.textContent =
        previous === undefined && block.at === undefined
          ? l10n.t("No block chosen yet")
          : describeBlock(block)
      // Attaching it again would take the focus from its button.
      if (picked.parentNode !== source) source.replaceChildren(picked)
    } else if (!typed) {
      const type = select(
        ACTION_TYPES.map((kind): [string, string] => [kind, typeNames[kind]]),
        block.type,
      )
      const at = coordinates(
        l10n.t("Target block"),
        readAs(isPosition, block.at) ?? record(data.bounds).min,
      )
      typed = () => ({ type: type.value, at: at.read() })
      source.replaceChildren(field(l10n.t("Block type"), type), at.row)
      if (previous !== undefined && !(isActionType(block.type) && isPosition(block.at))) {
        source.prepend(el("p", "mt-warning", describeBlock(block)))
      }
    }
    showOptions()
  }
  showBlock()
  /** A new action without a block has nothing to keep once its pick is cancelled. */
  function abandon() {
    if (previous !== undefined || block.at !== undefined) return
    // The pick may be cancelled from the picture. The panel only returns a focus it has.
    change.control.focus({ preventScroll: true })
    editor.cancel()
  }
  function choose(found: ActionTarget) {
    block = { ...found }
    half.value = ""
    if (found.type !== "button") cut.control.checked = false
    if (previous === undefined && id.value === suggested) {
      suggested = freeActionId(editor.current(), found.type)
      id.value = suggested
    }
    showBlock()
    // Setting values sends no event. This one updates the mark and clears an old error.
    id.dispatchEvent(new Event("input", { bubbles: true }))
    id.focus()
  }
  const opened = editor.edit({
    place: () => ({ list: "actions", key: previous }),
    title: previous === undefined ? l10n.t("Add action") : l10n.t("Edit {0}", previous),
    fields: [source, el("div", "", field(l10n.t("Name"), id), renaming), options],
    save(draft) {
      const { type, at } = typed?.() ?? block
      if (!isActionType(type) || !isPosition(at)) {
        throw new Error(l10n.t("Choose a block first."))
      }
      let fields: ActionFields
      if (type === "button") fields = { type, at, cutUnpress: cut.control.checked || undefined }
      else if (type === "door") {
        const side = half.value
        fields = { type, at, half: side === "lower" || side === "upper" ? side : undefined }
      } else fields = { type, at }
      const entry = entryToUpdate(draft.actions, previous)
      if (entry === undefined) addAction(draft, id.value, fields)
      else updateAction(draft, entry, id.value, fields)
      return { list: "actions", key: id.value }
    },
    conflict: (now) =>
      previous === undefined
        ? undefined
        : entryConflict(previous, action, now.data.actions, describeAction, isRecord, () =>
            editAction(now, previous),
          ),
    remove: previous === undefined ? undefined : (now) => dropAction(now, previous),
    leavePicture: change.stop,
    refresh: showBlock,
    action: () => ({ id: previous ?? id.value, previous, at: block.at }),
  })
  if (opened && previous === undefined && !target) change.start()
}

/** Adds an action on the selected block if that is possible, or asks for a block. */
function newAction(editor: Editor) {
  const pos = editor.selected()?.pos
  const found = pos && editor.picture()?.target(pos)
  const usable = typeof found === "object" && actionOn(editor.data, found) === undefined
  editAction(editor, undefined, usable ? found : undefined)
}

function clicksOn(data: Config, id: string) {
  return Object.entries(record(data.nodes)).flatMap(([name, node]) => {
    const on = record(record(node).on)
    return Object.hasOwn(on, id)
      ? [`${name} → ${shown(l10n.t("Target"), record(on[id]).to, isText)}`]
      : []
  })
}

/** Removes an action at once, or asks first when parts of the flow go with it. */
function dropAction(editor: Editor, id: string) {
  if (clicksOn(editor.data, id).length) confirmRemoval(editor, id)
  else editor.change((draft) => removeAction(draft, id))
}

/** Removing an action takes its clicks out of the flow, which can remove the whole flow. */
function confirmRemoval(editor: Editor, id: string) {
  const { data } = editor
  const after = structuredClone(data)
  removeAction(after, id)
  const outcome =
    after.nodes === undefined
      ? l10n.t(
          "The starting state waits for no other click, so the whole flow is removed and the mode changes to Automatic.",
        )
      : l10n.t("A state left without clicks becomes an end.")
  const lines = [
    l10n.t("This also removes these steps of the flow:"),
    ...clicksOn(data, id),
    outcome,
  ]
  editor.edit({
    place: () => ({ list: "actions", key: id }),
    title: l10n.t("Remove {0}", id),
    fields: [el("p", "mt-warning", lines.join("\n"))],
    save(draft) {
      removeAction(draft, id)
      return { list: "actions" }
    },
    conflict: (now) =>
      same(data.nodes, now.data.nodes) && same(data.defaultRoot, now.data.defaultRoot)
        ? undefined
        : {
            notice: l10n.t(
              "The flow changed outside this form. Reopen to see what is removed now.",
            ),
            reopen: Object.hasOwn(record(now.data.actions), id)
              ? () => confirmRemoval(now, id)
              : undefined,
          },
  })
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
      ["on", l10n.t("Wait for a click")],
      ["next", l10n.t("Continue by itself")],
      ["stop", l10n.t("End")],
    ],
    node.on !== undefined ? "on" : node.next !== undefined ? "next" : "stop",
  )
  const happens = el("div", "", field(l10n.t("What happens here"), policy))
  // The start needs clicks. Leave the choice open while it has something else.
  if (previous === data.defaultRoot && policy.value === "on") {
    const reason = hint(
      l10n.t("The simulation starts here, so this state has to wait for a click."),
    )
    reason.id = "mt-start-reason"
    policy.disabled = true
    policy.setAttribute("aria-describedby", reason.id)
    happens.append(reason)
  }
  const targets = Object.keys(nodes)
  if (previous === undefined) targets.push("")
  const targetOptions = (current: unknown) =>
    withCurrent(targets, current).map((key): [string, string] => [key, key || l10n.t("This state")])
  const next = record(node.next)
  const to = select(targetOptions(next.to), next.to)
  const ticks = numeric(readAs(isNumber, next.ticks) ?? 1, 1, MAX_EDGE_GT)
  // A target naming this state follows its new name, even when Overwrite has to add it again.
  const goTo = ({ value }: HTMLSelectElement) => (value && value !== previous ? value : name.value)
  const clicks = el("div", "mt-stack")
  const rows = new Map<HTMLElement, () => Transition>()
  const add = button(l10n.t("Add click"), () => append())
  const limit = () => {
    add.disabled = rows.size >= ids.length
  }
  limit()
  function append(from?: string, edge: Config = {}) {
    const used = new Set(Array.from(rows.values(), (read) => read().action))
    const action = select(withCurrent(ids, from), from ?? ids.find((id) => !used.has(id)))
    const target = select(targetOptions(edge.to), edge.to)
    const opened = readAs(isNumber, edge.ticks)
    const run = select(
      [
        ["quiet", l10n.t("Until it settles")],
        ["click", l10n.t("Only the click")],
        ["ticks", l10n.t("A number of ticks")],
      ],
      opened === undefined ? "quiet" : opened === 0 ? "click" : "ticks",
    )
    const duration = numeric(opened || 1, 1, MAX_EDGE_GT)
    const length = dependent(run, () =>
      run.value === "ticks" ? [field(l10n.t("Ticks to run"), duration)] : [],
    )
    const row = el(
      "div",
      "mt-transition",
      group(
        field(l10n.t("Action"), action),
        field(l10n.t("Then run"), run),
        length,
        field(l10n.t("Go to"), target),
      ),
      tools(
        button(
          l10n.t("Remove"),
          () => {
            row.remove()
            rows.delete(row)
            limit()
          },
          "mt-danger",
        ),
      ),
    )
    function ticksToRun() {
      if (run.value === "ticks") return duration.valueAsNumber
      if (run.value === "click") return 0
      // A file may leave out the ticks or say "quiet", which means the same.
      return edge.ticks === undefined ? undefined : "quiet"
    }
    rows.set(row, () => ({ from, action: action.value, to: goTo(target), ticks: ticksToRun() }))
    clicks.append(row)
    limit()
  }
  for (const [action, edge] of Object.entries(record(node.on))) append(action, record(edge))
  const options = dependent(policy, () => {
    if (policy.value === "stop") {
      return [hint(l10n.t("Playback ends when it reaches this state."))]
    }
    if (policy.value === "next") {
      return [group(field(l10n.t("Ticks to wait"), ticks), field(l10n.t("Go to"), to))]
    }
    if (rows.size === 0 && ids.length) append()
    return [clicks, tools(add)]
  })
  editor.edit({
    place: () => ({ list: "nodes", key: previous }),
    title: previous === undefined ? l10n.t("Add state") : l10n.t("Edit {0}", previous),
    fields: [field(l10n.t("Name"), name), happens, options],
    save(draft) {
      const entry = entryToUpdate(draft.nodes, previous)
      if (policy.value === "on") {
        if (!rows.size) {
          throw new Error(l10n.t("Add a click, or change what happens here."))
        }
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
      return { list: "nodes", key: name.value }
    },
    conflict: (now) =>
      previous === undefined
        ? undefined
        : entryConflict(previous, node, now.data.nodes, describeNode, isEditableNode, () =>
            editNode(now, previous),
          ),
  })
}

function describeAction(action: unknown) {
  if (!isRecord(action)) return fault(l10n.t("Action"), action)
  return [
    describeBlock(action),
    ...faults([
      [l10n.t("Door half"), action.half, (value) => value === "lower" || value === "upper"],
      [l10n.t("Stays pressed"), action.cutUnpress, (value) => value === true],
    ]),
  ].join(" · ")
}

/** A form edits one kind of state, so it would drop what belongs to the others. */
function isEditableNode(node: unknown) {
  return (
    isRecord(node) &&
    ["on", "next", "stop"].filter((policy) => node[policy] !== undefined).length < 2
  )
}

const tickCount = (ticks: number) => (ticks === 1 ? l10n.t("1 tick") : l10n.t("{0} ticks", ticks))

function describeRun(ticks: unknown) {
  if (ticks === undefined || ticks === "quiet") return l10n.t("run until it settles")
  if (ticks === 0) return l10n.t("only the click")
  return shown(l10n.t("Duration"), ticks, isNumber, (n) => l10n.t("run {0}", tickCount(n)))
}

function describeNode(node: unknown) {
  if (!isRecord(node)) return fault(l10n.t("State"), node)
  const { on, next, stop } = node
  const clicks = Object.entries(record(on))
  const lines = clicks.map(([action, edge]) => {
    const click = l10n.t("Click {0}", action)
    if (!isRecord(edge)) return `${click} → ${fault(l10n.t("Target"), edge)}`
    return `${click} → ${describeRun(edge.ticks)} → ${shown(l10n.t("Target"), edge.to, isText)}`
  })
  if (on !== undefined && !clicks.length) lines.push(fault(l10n.t("Clicks"), on))
  if (isRecord(next)) {
    const delay = shown(l10n.t("Duration"), next.ticks, isNumber, (n) =>
      l10n.t("After {0}", tickCount(n)),
    )
    lines.push(`${delay} → ${shown(l10n.t("Target"), next.to, isText)}`)
  } else if (next !== undefined) lines.push(fault(l10n.t("Next state"), next))
  if (stop !== undefined) {
    lines.push(stop === true ? l10n.t("Playback ends here") : fault(l10n.t("End"), stop))
  }
  return lines.length ? lines.join("\n") : fault(l10n.t("What happens here"), undefined)
}

export function interaction(editor: Editor) {
  const { data, change, open } = editor
  const picture = editor.picture()
  const actions = record(data.actions)
  const ids = Object.keys(actions)
  const add = button(l10n.t("Add action"), () => newAction(editor), "mt-primary")
  const list = section("actions", l10n.t("Actions"), add)
  if (data.actions !== undefined && !isRecord(data.actions)) {
    add.disabled = true
    list.append(el("p", "mt-warning", fixInSource("actions", "an object")))
  } else if (!ids.length && open?.list !== "actions") {
    list.append(hint(l10n.t("Add an action for every block that readers can click.")))
  }
  const actionRows = Object.entries(actions).map(([id, value]): [string, HTMLElement] => {
    const edit = button(l10n.t("Edit"), () => editAction(editor, id))
    const remove = button(l10n.t("Remove"), () => dropAction(editor, id), "mt-danger")
    const { at } = record(value)
    const show = picture && isPosition(at) ? () => picture.select(at) : undefined
    return [id, item(id, describeAction(value), isRecord(value) ? [edit, remove] : [remove], show)]
  })
  list.append(...listRows(editor, "actions", actionRows))
  const settings = settingsSection(editor)
  // An open state form outlives a table that was removed outside it.
  if (data.nodes === undefined && open?.list !== "nodes") return [settings, list]
  const addNode = button(l10n.t("Add state"), () => editNode(editor))
  const flow = section("nodes", l10n.t("Flow"), addNode)
  if (data.nodes !== undefined && !isRecord(data.nodes)) {
    addNode.disabled = true
    flow.append(el("p", "mt-warning", fixInSource("nodes", "an object")))
  }
  const nodeRows = Object.entries(record(data.nodes)).map(([key, value]): [string, HTMLElement] => {
    const label = key === data.defaultRoot ? l10n.t("{0} · Start", key) : key
    const edit = button(l10n.t("Edit"), () => editNode(editor, key))
    const remove = button(
      l10n.t("Remove"),
      () => change((draft) => removeNode(draft, key)),
      "mt-danger",
    )
    const buttons = isEditableNode(value) ? [edit, remove] : [remove]
    return [key, item(label, describeNode(value), buttons)]
  })
  flow.append(...listRows(editor, "nodes", nodeRows))
  return [settings, list, flow]
}

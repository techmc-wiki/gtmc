import type { Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { type Config, type Edit, isPosition, type OpenAction } from "./document"
import type { PickRequest, Picture } from "./picture"
import type { Branch } from "./timeline"

/** What an outside change did to the item an open form edits. */
export interface Conflict {
  notice: string
  /** Opens the form again on the current item. Absent when there is no item to edit. */
  reopen?: () => void
}

/** A row of a list, or the list itself without a key. */
export interface Place {
  list: string
  key?: string
}

export interface Form {
  /** The row the form replaces. When there is no such row, the form comes last in the list. */
  place: (now: Config) => Place
  title: string
  fields: HTMLElement[]
  /** Returns the place of the saved item. */
  save: (draft: Config) => Place
  conflict: (now: Editor) => Conflict | undefined
  remove?: (now: Editor) => void
  /** Ends what the form does in the picture. Runs on close and before the picture is replaced. */
  leavePicture?: () => void
  /** Runs after the picture was replaced or went away. */
  refresh?: () => void
  action?: () => OpenAction
}

export interface Editor {
  data: Config
  /** The flow of the interaction file beside a presentation, undefined while it is invalid. */
  branches?: Branch[]
  /** Where the open form belongs. The form takes the place of `slot`. */
  open?: Place & { slot: HTMLElement }
  /** The selected block. Like those of the picture, its position is in the open file's terms. */
  selected: () => Pos | undefined
  picture: () => Picture | undefined
  /** The file as last read. An open form keeps the `data` it was opened with. */
  current: () => Config
  /** Opens a form. False when another one has changes, which stays open instead. */
  edit: (form: Form) => boolean
  change: (save: Edit) => void
  /** Closes the open form without saving. */
  cancel: () => void
  /** Updates the marks after the open form changed its action. */
  mark: () => void
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  ...children: (Node | string)[]
) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children)
  return node
}

export function button(label: string, run: () => void, variant = "") {
  const node = el("button", variant, label)
  node.type = "button"
  node.addEventListener("click", run)
  return node
}

export function tools(...children: HTMLElement[]) {
  return el("div", "mt-tools", ...children)
}

export function group(...fields: HTMLElement[]) {
  return el("div", "mt-fields", ...fields)
}

export function hint(text: string) {
  return el("p", "mt-hint", text)
}

/** Focus goes to the button in the heading when the row it should return to is gone. */
export function section(list: string, title: string, action?: HTMLButtonElement) {
  const heading = el("div", "mt-heading", el("h3", "", title))
  if (action) heading.append(action)
  const box = el("section", "mt-section", heading)
  box.dataset.place = list
  return box
}

/** With `show`, the text is a button that shows the item in the picture. */
export function item(
  title: string,
  description: string,
  actions: HTMLButtonElement[],
  show?: () => void,
) {
  const text = show ? button("", show, "mt-summary") : el("div", "mt-summary")
  if (show) text.title = l10n.t("Show this block in the picture")
  text.append(el("strong", "", title), el("span", "mt-hint", description))
  return el("div", "mt-item", text, tools(...actions))
}

/** The rows of a list, with the slot of the open form if it belongs there. */
export function listRows({ open }: Editor, list: string, rows: [key: string, row: HTMLElement][]) {
  const own = open?.list === list ? open : undefined
  const nodes = rows.map(([key, row]) => {
    if (own && key === own.key) return own.slot
    row.dataset.place = `${list}/${key}`
    return row
  })
  if (own && !nodes.includes(own.slot)) nodes.push(own.slot)
  return nodes
}

/** Replaces everything around `kept`, which stays attached, by what surrounds `slot`. */
export function replaceAround(host: Element, fresh: Element, kept: Element, slot: Element) {
  const branch = [...host.children].find((node) => node.contains(kept))
  const twin = [...fresh.children].find((node) => node.contains(slot))
  if (!branch || !twin) return
  replaceAround(branch, twin, kept, slot)
  while (branch.previousSibling) branch.previousSibling.remove()
  while (branch.nextSibling) branch.nextSibling.remove()
  const nodes = [...fresh.childNodes]
  const index = nodes.findIndex((node) => node === twin)
  branch.before(...nodes.slice(0, index))
  branch.after(...nodes.slice(index + 1))
}

export function field(label: string, control: HTMLElement) {
  return el("label", "mt-field", label, control)
}

export function input(value: unknown, required = true) {
  const node = el("input", "")
  node.value = String(value ?? "")
  node.required = required
  node.autocomplete = "off"
  node.spellcheck = false
  return node
}

export function numeric(
  value: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
  required = true,
) {
  const node = input(value, required)
  node.type = "number"
  node.min = String(min)
  node.max = String(max)
  return node
}

export function check(label: string, checked = false) {
  const control = el("input", "")
  control.type = "checkbox"
  control.checked = checked
  return { control, element: el("label", "mt-check", control, label) }
}

export interface Choice<T> {
  element: HTMLElement
  value: () => T
}

/** Radio buttons, each with an optional line of explanation. */
export function choice<T extends string>(
  title: string,
  options: [value: T, label: string, explanation?: string][],
  value: T,
): Choice<T> {
  let current = value
  const element = el("fieldset", "mt-choice", el("legend", "", title))
  for (const [option, label, explanation] of options) {
    const control = el("input", "")
    control.type = "radio"
    control.name = title
    control.value = option
    control.checked = option === value
    control.addEventListener("change", () => {
      current = option
    })
    const text = el("span", "", label)
    if (explanation) text.append(el("span", "mt-hint", explanation))
    element.append(el("label", "mt-check", control, text))
  }
  return { element, value: () => current }
}

export interface Setting {
  label: string
  fields: HTMLElement[]
  /** Whether the form holds something else than the default. */
  unusual: () => boolean
}

/** A collapsed part of a form. Its summary names the settings that are not at their default. */
export function advancedSettings() {
  let settings: Setting[] = []
  const summary = el("summary", "")
  const content = el("div", "mt-stack")
  const element = el("details", "mt-advanced", summary, content)
  // A control in a closed part cannot show why it fails validation.
  element.addEventListener(
    "invalid",
    () => {
      element.open = true
    },
    true,
  )
  function summarize() {
    const names = settings.flatMap(({ label, unusual }) => (unusual() ? [label] : []))
    summary.textContent = names.length
      ? l10n.t("Advanced · Changed: {0}", names.join(", "))
      : l10n.t("Advanced")
  }
  content.addEventListener("input", summarize)
  return {
    element,
    show(next: Setting[]) {
      settings = next
      content.replaceChildren(...next.flatMap(({ fields }) => fields))
      if ([...content.querySelectorAll("input")].some(({ validity }) => !validity.valid)) {
        element.open = true
      }
      summarize()
    },
  }
}

/** A button that starts a pick, and cancels it while it runs. `request` runs at each start. */
export function picker(
  editor: Editor,
  label: string,
  request: (picture: Picture) => Omit<PickRequest, "cancel"> & { cancel?: () => void },
) {
  let running: { stop: () => void; cancel?: () => void } | undefined
  const control = button(label, () => {
    if (!running) {
      start()
      return
    }
    const { cancel } = running
    stop()
    cancel?.()
  })
  function ended() {
    running = undefined
    control.textContent = label
  }
  function stop() {
    running?.stop()
    ended()
  }
  function start() {
    const picture = editor.picture()
    if (!picture) return
    const { prompt, reject, done, cancel } = request(picture)
    control.textContent = l10n.t("Cancel picking")
    running = {
      cancel,
      stop: picture.pick({
        prompt,
        reject,
        done(pos) {
          ended()
          done(pos)
        },
        cancel() {
          ended()
          cancel?.()
        },
      }),
    }
  }
  return { control, start, stop }
}

export function select(values: readonly (string | [string, string])[], value: unknown) {
  const node = el("select", "")
  for (const entry of values) {
    const [key, label] = typeof entry === "string" ? [entry, entry] : entry
    const option = el("option", "", label)
    option.value = key
    option.selected = key === value
    node.append(option)
  }
  return node
}

/** Detach inactive controls so native form validation only visits the visible inputs. */
export function dependent(control: HTMLElement, fields: () => HTMLElement[]) {
  const box = el("div", "mt-stack")
  const update = () => box.replaceChildren(...fields())
  control.addEventListener("change", update)
  update()
  return box
}

export function coordinates(title: string, value: unknown) {
  const initial = isPosition(value) ? value : [0, 0, 0]
  const inputs = initial.map((n) => numeric(n, -(2 ** 31), 2 ** 31 - 1))
  const labels = inputs.map((control, axis) => field(["X", "Y", "Z"][axis], control))
  const row = el("fieldset", "mt-position", el("legend", "", title), group(...labels))
  function write(pos: Pos) {
    inputs.forEach((control, axis) => {
      control.value = String(pos[axis])
    })
    // Setting values sends no event. Forms listen for one.
    row.dispatchEvent(new Event("input", { bubbles: true }))
  }
  return {
    row,
    read: (): Pos => [inputs[0].valueAsNumber, inputs[1].valueAsNumber, inputs[2].valueAsNumber],
    write,
  }
}

/** Coordinates that can also be taken from any block in the picture. */
export function blockPosition(
  editor: Editor,
  title: string,
  label: string,
  prompt: string,
  value: unknown,
  onStart: () => void,
) {
  const { row, read, write } = coordinates(title, value)
  const pick = picker(editor, label, () => {
    onStart()
    return { prompt, reject: () => undefined, done: write }
  })
  row.append(tools(pick.control))
  return { row, read, write, pick }
}

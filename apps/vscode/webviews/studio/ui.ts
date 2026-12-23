import type { Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { type Block, type Config, type Edit, isPosition } from "./document"

/** What an outside change did to the item an open form edits. */
export interface Conflict {
  notice: string
  /** Opens the form again on the current item. Absent when there is no item to edit. */
  reopen?: () => void
}

export interface Editor {
  data: Config
  /** Branch names of the interaction file beside a presentation, undefined while it is invalid. */
  branches?: string[]
  selected: () => Block | undefined
  edit: (
    title: string,
    fields: HTMLElement[],
    save: Edit,
    conflict: (now: Editor) => Conflict | undefined,
  ) => void
  change: (save: Edit) => void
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

export function section(title: string, action: HTMLButtonElement) {
  return el("section", "mt-section", el("div", "mt-heading", el("h3", "", title), action))
}

export function item(title: string, description: string, ...actions: HTMLButtonElement[]) {
  return el(
    "div",
    "mt-item",
    el("div", "mt-summary", el("strong", "", title), hint(description)),
    tools(...actions),
  )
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
export function dependent(
  control: HTMLSelectElement | HTMLInputElement,
  fields: () => HTMLElement[],
) {
  const box = el("div", "mt-stack")
  const update = () => box.replaceChildren(...fields())
  control.addEventListener("change", update)
  update()
  return box
}

export function coordinates(
  title: string,
  value: unknown,
  selected?: Editor["selected"],
  onPick?: (block: string) => void,
) {
  const initial = isPosition(value) ? value : [0, 0, 0]
  const inputs = initial.map((n) => numeric(n, -(2 ** 31), 2 ** 31 - 1))
  const labels = inputs.map((control, axis) => field(["X", "Y", "Z"][axis], control))
  const row = el("fieldset", "mt-position", el("legend", "", title), group(...labels))
  if (selected) {
    const status = el("span", "mt-hint")
    status.setAttribute("role", "status")
    row.append(
      tools(
        button(l10n.t("Use selected block"), () => {
          const pick = selected()
          if (!pick) {
            status.textContent = l10n.t("Select a block in the schematic first.")
            return
          }
          inputs.forEach((control, axis) => {
            control.value = String(pick.pos[axis])
          })
          status.textContent = pick.block
          onPick?.(pick.block)
        }),
        status,
      ),
    )
  }
  return {
    row,
    read: (): Pos => [inputs[0].valueAsNumber, inputs[1].valueAsNumber, inputs[2].valueAsNumber],
  }
}

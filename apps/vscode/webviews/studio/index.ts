import { parseSidecar } from "@gtmc/microtiming/live"
import type { Pos } from "@gtmc/microtiming/wire"

import {
  type Block,
  type Edit,
  editDocument,
  message,
  readDocument,
  replaceDocument,
  simulationBlock,
  type StudioDocument,
} from "./document"
import { interaction } from "./interaction"
import { presentation } from "./presentation"
import { mountSimulation } from "./simulation"
import { branchNames } from "./timeline"
import { button, type Editor, el, hint, tools } from "./ui"

// oxlint-disable-next-line import/no-unassigned-import
import "./studio.css"

interface StudioOptions {
  mode: "schematic" | "interaction" | "presentation"
  schematic?: Uint8Array
  text: string
  interaction?: string
  onEdit: (text: string) => void
}

function mountEditor(
  panel: HTMLElement,
  options: StudioOptions,
  selected: () => Block | undefined,
  notify: (text: string) => void,
) {
  if (options.mode === "schematic") return
  const kind = options.mode
  let text = options.text
  let offset: Pos = [0, 0, 0]
  let branches: string[] = []
  let notice = ""
  if (kind === "presentation") {
    if (options.interaction === undefined) {
      notice = "Add a matching .interaction.json with a graph before publishing this presentation."
    } else {
      try {
        const context = parseSidecar(new TextEncoder().encode(options.interaction))
        offset = context.placementOffset
        if (context.mode === "live") {
          notice =
            "Live interactions cannot play presentation cues. Switch the interaction to graph mode before publishing."
        } else branches = branchNames(context.source)
      } catch (error) {
        notice = `Check the associated interaction before using block coordinates: ${message(error)}`
      }
    }
  }
  const body = el("div", "mt-body")
  const diagnostic = el("p", "mt-error")
  diagnostic.setAttribute("role", "alert")
  const heading = el("h2", "")
  const source = button("Edit JSON", () => openSource())
  const header = el("div", "mt-heading mt-panel-title", heading, source)
  panel.append(header, diagnostic, body)
  let previousFocus = -1
  let scroll = 0

  function showError(error: unknown) {
    diagnostic.textContent = message(error)
    diagnostic.scrollIntoView({ block: "nearest" })
  }

  function accept(document: StudioDocument & { text: string }) {
    const changed = document.text !== text
    text = document.text
    show(document)
    if (changed) notify(text)
  }

  function change(edit: Edit) {
    if (!source.hidden) rememberPosition()
    try {
      accept(editDocument(kind, text, edit))
    } catch (error) {
      showError(error)
    }
  }

  function rememberPosition() {
    const active = panel.ownerDocument.activeElement
    previousFocus = Array.prototype.indexOf.call(panel.querySelectorAll("button"), active)
    scroll = panel.scrollTop
  }

  function openForm(title: string, fields: HTMLElement[], apply: () => void, cancellable = true) {
    rememberPosition()
    heading.textContent = title
    source.hidden = true
    diagnostic.textContent = ""
    // VS Code disables form navigation. Run native validation without submitting the form.
    const form = el("form", "mt-stack", ...fields)
    const submit = button(
      "Apply",
      () => {
        if (form.reportValidity()) apply()
      },
      "mt-primary",
    )
    const actions = tools(submit)
    if (cancellable) actions.append(button("Cancel", () => show()))
    form.append(actions)
    form.addEventListener("keydown", (event) => {
      if (
        event.isComposing ||
        event.key !== "Enter" ||
        !(event.target instanceof HTMLInputElement)
      ) {
        return
      }
      event.preventDefault()
      submit.click()
    })
    body.replaceChildren(form)
    panel.scrollTop = 0
    form.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true })
  }

  function openSource(error?: unknown) {
    const area = el("textarea", "mt-source")
    area.value = text
    area.required = true
    area.spellcheck = false
    area.setAttribute("aria-label", "Configuration JSON")
    openForm(
      "JSON source",
      [
        area,
        hint(
          "For schema completions and line diagnostics, use Reopen Editor With… → Text Editor in VS Code.",
        ),
      ],
      () => {
        const next = text.includes("\r\n") ? area.value.replaceAll("\n", "\r\n") : area.value
        try {
          accept(replaceDocument(kind, text, next))
        } catch (error_) {
          showError(error_)
        }
      },
      error === undefined,
    )
    if (error !== undefined) showError(error)
  }

  function show(config?: StudioDocument) {
    try {
      const { data, warning } = config ?? readDocument(kind, text)
      const editor: Editor = {
        data,
        selected: !options.schematic
          ? undefined
          : () => {
              const pick = selected()
              return pick && kind === "presentation" ? simulationBlock(pick, offset) : pick
            },
        edit: (title, fields, save) => openForm(title, fields, () => change(save)),
        change,
      }
      const fields = kind === "interaction" ? interaction(editor) : presentation(editor, branches)
      if (notice) fields.unshift(el("p", "mt-warning", notice))
      if (warning) {
        fields.unshift(
          el(
            "p",
            "mt-warning",
            `The simulator rejects this file. ${warning}. You can keep editing and fix one problem at a time.`,
          ),
        )
      }
      heading.textContent = kind === "interaction" ? "Interaction" : "Presentation timeline"
      source.hidden = false
      diagnostic.textContent = ""
      body.replaceChildren(...fields)
      panel.scrollTop = scroll
      if (previousFocus >= 0) {
        panel.querySelectorAll("button")[previousFocus]?.focus({ preventScroll: true })
      }
      previousFocus = -1
    } catch (error) {
      openSource(error)
    }
  }
  show()
}

/** Mount a self-contained authoring surface. The host owns the document and undo history. */
export function mountStudio(root: HTMLElement, options: StudioOptions): () => void {
  const { mode, schematic } = options
  const shell = el("div", "gtmc-studio")
  root.replaceChildren(shell)
  const viewer = el("div", "mt-viewer")
  const panel = el("div", "mt-panel")
  let active = mode === "interaction" ? options.text : options.interaction
  let pick: Block | undefined
  let dispose: (() => void) | undefined
  const refresh = button("Refresh simulation", preview, "mt-primary")
  const state = el("span", "mt-hint")
  state.setAttribute("role", "status")
  const stage = el("div", "mt-stage")
  function preview() {
    if (!schematic) return
    dispose?.()
    dispose = undefined
    pick = undefined
    viewer.replaceChildren()
    state.textContent = ""
    refresh.disabled = true
    try {
      dispose = mountSimulation(viewer, schematic, active, (pos, block) => {
        pick = { pos, block }
      })
    } catch (error) {
      viewer.append(el("p", "mt-error", message(error)))
    }
  }
  if (schematic) {
    shell.append(stage)
    if (mode === "interaction") stage.append(el("div", "mt-toolbar", state, refresh))
    stage.append(viewer)
    preview()
  } else {
    shell.append(
      hint(
        "No matching .litematic found. Keep the schematic beside its JSON files with the same base name to enable the preview and block picking.",
      ),
    )
  }
  if (mode !== "schematic") {
    shell.append(panel)
    mountEditor(
      panel,
      options,
      () => pick,
      (text) => {
        if (mode === "interaction" && schematic) {
          active = text
          refresh.disabled = false
          state.textContent = "Settings changed. Refresh to restart."
        }
        options.onEdit(text)
      },
    )
  }
  return () => {
    dispose?.()
    dispose = undefined
    shell.remove()
  }
}

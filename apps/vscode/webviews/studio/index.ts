import { readConfig } from "@gtmc/microtiming/edit"
import { parseSidecar } from "@gtmc/microtiming/live"
import type { Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import type { StudioMode } from "../../src/studio/protocol"
import {
  actionMarks,
  actionOn,
  type ActionTarget,
  type Block,
  type Config,
  type Edit,
  editDocument,
  type FileKind,
  message,
  readDocument,
  replaceDocument,
  simulationBlock,
  type StudioDocument,
} from "./document"
import { editAction, interaction } from "./interaction"
import type { Picture } from "./picture"
import { presentation } from "./presentation"
import { mountSimulation } from "./simulation"
import { branchNames } from "./timeline"
import { button, type Conflict, type Editor, el, hint, tools } from "./ui"

// oxlint-disable-next-line import/no-unassigned-import
import "./studio.css"

export interface StudioContent {
  /** Undefined when the file does not exist or fails to load, null when it cannot be looked up. */
  schematic?: Uint8Array | null
  text: string
  /** Undefined when the file does not exist, null when it cannot be looked up. */
  interaction?: string | null
}

export interface Studio {
  update(content: StudioContent): void
  dispose(): void
}

/** What a presentation needs from the interaction file beside it. */
function readSibling(text?: string | null) {
  const sibling: { offset: Pos; branches?: string[]; warning: string } = {
    offset: [0, 0, 0],
    branches: [],
    warning: "",
  }
  if (text === null) {
    sibling.branches = undefined
    return sibling
  }
  if (text === undefined) {
    sibling.warning = l10n.t(
      "Add a matching .interaction.json with a graph before publishing this presentation.",
    )
    return sibling
  }
  try {
    const context = parseSidecar(new TextEncoder().encode(text))
    sibling.offset = context.placementOffset
    if (context.mode === "live") {
      sibling.warning = l10n.t(
        "Live interactions cannot play presentation cues. Switch the interaction to graph mode before publishing.",
      )
    } else sibling.branches = branchNames(context.source)
  } catch (error) {
    sibling.branches = undefined
    sibling.warning = l10n.t(
      "Check the associated interaction before using block coordinates: {0}",
      message(error),
    )
  }
  return sibling
}

/** Name a button and its row. A cue has no ID, so the text of its whole row stands in for one. */
function identify(target: HTMLButtonElement) {
  const title = target.closest("section")?.querySelector("h3")
  const row = target.closest("li") ?? target.closest(".mt-item")?.querySelector("strong")
  return [title, row, target].map((node) => node?.textContent).join("\n")
}

function mountEditor(
  panel: HTMLElement,
  kind: FileKind,
  content: StudioContent,
  selected: () => Block | undefined,
  notify: (text: string) => void,
) {
  let { text, interaction: siblingText } = content
  let sibling = kind === "presentation" ? readSibling(siblingText) : undefined
  const body = el("div", "mt-body")
  const diagnostic = el("p", "mt-error")
  diagnostic.setAttribute("role", "alert")
  const notice = el("p", "mt-warning")
  notice.setAttribute("role", "status")
  const heading = el("h2", "")
  const source = button(l10n.t("Edit JSON"), () => openSource())
  const cancel = button(l10n.t("Cancel"), () => show())
  const header = el("div", "mt-heading mt-panel-title", heading, source)
  panel.append(header, diagnostic, body)
  let previousFocus = -1
  let previousButton = ""
  // The file changed since the panel last showed it, so an index may now point at another item.
  let external = false
  let scroll = 0
  // The open form's response to an outside change of the file or its sibling. Undefined while the
  // panel shows the document.
  let outsideChange: ((textChanged: boolean) => void) | undefined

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
    try {
      accept(editDocument(kind, text, edit))
    } catch (error) {
      showError(error)
    }
  }

  function rememberPosition() {
    const active = panel.ownerDocument.activeElement
    const buttons = [...panel.querySelectorAll("button")]
    previousFocus = buttons.findIndex((target) => target === active)
    previousButton = previousFocus < 0 ? "" : identify(buttons[previousFocus])
    scroll = panel.scrollTop
  }

  // Updates also arrive while the user types in another editor. An unfocused page keeps its active
  // element, and focusing a control there would take the keyboard away from that editor.
  function hasFocus() {
    const page = panel.ownerDocument
    return page.hasFocus() && panel.contains(page.activeElement)
  }

  function openForm(
    title: string,
    fields: HTMLElement[],
    apply: () => void,
    onOutsideChange: (textChanged: boolean) => void,
    cancellable = true,
  ) {
    if (!outsideChange) rememberPosition()
    outsideChange = onOutsideChange
    const focus = cancellable || hasFocus()
    heading.textContent = title
    source.hidden = true
    diagnostic.textContent = notice.textContent = ""
    // VS Code disables form navigation. Run native validation without submitting the form.
    const form = el("form", "mt-stack", ...fields)
    const run = () => {
      if (form.reportValidity()) apply()
    }
    const submit = button(l10n.t("Apply"), run, "mt-primary")
    const actions = tools(submit)
    if (cancellable) actions.append(cancel)
    form.append(notice, actions)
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
    if (focus) {
      form.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true })
    }
    return { actions, submit, run }
  }

  const openFields: Editor["edit"] = (title, fields, save, conflict) => {
    let stale = false
    let found: Conflict | undefined
    const { submit, run } = openForm(
      title,
      fields,
      () => change(save),
      (textChanged) => {
        stale ||= textChanged
        let data: Config | undefined
        try {
          data = readConfig(text)
        } catch {
          // There is nothing to compare with. Apply reports the error.
        }
        found = data && conflict(editorFor(data))
        submit.disabled = found !== undefined
        overwrite.hidden = !found
        reopen.hidden = !found?.reopen
        const general = stale
          ? l10n.t(
              "The file changed outside this form. Apply writes this form’s values over the current file.",
            )
          : ""
        notice.textContent = found?.notice ?? general
      },
    )
    const overwrite = button(l10n.t("Overwrite"), run, "mt-danger")
    const reopen = button(l10n.t("Reopen"), () => found?.reopen?.())
    overwrite.hidden = reopen.hidden = true
    submit.after(overwrite, reopen)
  }

  function editorFor(data: Config): Editor {
    return {
      data,
      branches: sibling?.branches,
      selected: () => {
        const pick = selected()
        return pick && sibling ? simulationBlock(pick, sibling.offset) : pick
      },
      edit: openFields,
      change,
    }
  }

  /** Without an error the user asked for the source. With one, the panel cannot show the text. */
  function openSource(error?: unknown) {
    const area = el("textarea", "mt-source")
    area.value = text
    // The control normalizes line endings, so compare with its own value.
    let loaded = area.value
    area.required = true
    area.spellcheck = false
    area.setAttribute("aria-label", l10n.t("Configuration JSON"))
    const { actions } = openForm(
      l10n.t("JSON source"),
      [
        area,
        hint(
          l10n.t(
            "For schema completions and line diagnostics, use Reopen Editor With… → Text Editor in VS Code.",
          ),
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
      (textChanged) => {
        if (!textChanged) return
        if (area.value !== loaded) {
          notice.textContent = l10n.t(
            "The file changed outside this form. Apply replaces the whole file with this JSON.",
          )
          if (!cancel.isConnected) actions.append(cancel)
        } else if (error === undefined) {
          area.value = text
          loaded = area.value
          diagnostic.textContent = notice.textContent = ""
        } else show()
      },
      error === undefined,
    )
    if (error !== undefined) showError(error)
  }

  function show(config?: StudioDocument) {
    if (!outsideChange) rememberPosition()
    try {
      const { data, warning } = config ?? readDocument(kind, text)
      const editor = editorFor(data)
      const fields = sibling ? presentation(editor) : interaction(editor)
      if (sibling?.warning) fields.unshift(el("p", "mt-warning", sibling.warning))
      if (warning) {
        fields.unshift(
          el(
            "p",
            "mt-warning",
            l10n.t(
              "The simulator rejects this file. {0}. You can keep editing and fix one problem at a time.",
              warning,
            ),
          ),
        )
      }
      const focus = hasFocus()
      outsideChange = undefined
      heading.textContent =
        kind === "interaction" ? l10n.t("Interaction") : l10n.t("Presentation timeline")
      source.hidden = false
      diagnostic.textContent = ""
      body.replaceChildren(...fields)
      panel.scrollTop = scroll
      const target = panel.querySelectorAll("button")[previousFocus]
      if (focus && target && (!external || identify(target) === previousButton)) {
        target.focus({ preventScroll: true })
      }
      external = false
    } catch (error) {
      openSource(error)
    }
  }
  show()

  function update(next: StudioContent) {
    const textChanged = next.text !== text
    const siblingChanged = sibling !== undefined && next.interaction !== siblingText
    text = next.text
    if (textChanged) external = true
    if (siblingChanged) {
      siblingText = next.interaction
      sibling = readSibling(siblingText)
    }
    if (!textChanged && !siblingChanged) return
    if (outsideChange) outsideChange(textChanged)
    else show()
  }

  return {
    update,
    /** Open the form for a block's action, new or existing. An open form keeps its input. */
    declare(target: ActionTarget) {
      if (outsideChange) {
        showError(new Error(l10n.t("Apply or cancel the open form first.")))
        return
      }
      const data = readConfig(text)
      editAction(editorFor(data), actionOn(data, target), target)
    },
  }
}

/** Mount a self-contained authoring surface. The host owns the document and undo history. */
export function mountStudio(
  root: HTMLElement,
  options: StudioContent & {
    mode: StudioMode
    onEdit: (text: string) => void
    onOpenInteraction: () => void
  },
): Studio {
  const { mode, onEdit } = options
  const viewer = el("div", "mt-viewer")
  const refresh = button(l10n.t("Refresh simulation"), preview, "mt-primary")
  const state = el("span", "mt-hint")
  state.setAttribute("role", "status")
  const stage = el("div", "mt-stage", el("div", "mt-toolbar", state, refresh), viewer)
  const missing = hint(
    l10n.t(
      "No matching .litematic found. Keep the schematic beside its JSON files with the same base name to enable the preview and block picking.",
    ),
  )
  const shell = el("div", "gtmc-studio", missing)
  root.replaceChildren(shell)

  let schematic: Uint8Array | null | undefined
  // The interaction text the simulation should use, and the one it was started with.
  let settings = mode === "interaction" ? options.text : (options.interaction ?? undefined)
  let running: string | undefined
  let pick: Block | undefined
  let target: ActionTarget | undefined
  const declare = button("", () => target && editor?.declare(target))
  let picture: (Picture & { dispose(): void }) | undefined

  function compare() {
    const changed = settings !== running
    refresh.disabled = !changed
    state.textContent = changed ? l10n.t("Settings changed. Refresh to restart.") : ""
    offer()
  }

  function offer() {
    let existing: string | undefined
    let available = target !== undefined
    try {
      const data = settings === undefined ? {} : readConfig(settings)
      picture?.mark(actionMarks(data))
      existing = target && actionOn(data, target)
    } catch {
      // The panel shows the source of an unreadable file, which has to be repaired first.
      available = false
    }
    declare.disabled = !available
    declare.textContent = existing === undefined ? l10n.t("Add action") : l10n.t("Edit action")
  }

  function preview() {
    picture?.dispose()
    picture = undefined
    pick = target = undefined
    viewer.replaceChildren()
    if (!schematic) return
    running = settings
    compare()
    try {
      picture = mountSimulation(
        viewer,
        schematic,
        running,
        (pos, block) => {
          pick = { pos, block }
          const found = picture?.target(pos)
          target = typeof found === "object" ? found : undefined
          offer()
        },
        mode === "interaction" ? declare : undefined,
      )
      offer()
    } catch (error) {
      viewer.append(el("p", "mt-error", message(error)))
    }
  }

  function load(next?: Uint8Array | null) {
    if (next === schematic) return
    missing.hidden = next === null
    if (!next) stage.replaceWith(missing)
    else if (!schematic) missing.replaceWith(stage)
    schematic = next
    preview()
  }

  let editor: ReturnType<typeof mountEditor> | undefined
  let updateEditor: ((content: StudioContent) => void) | undefined
  load(options.schematic)
  const panel = el("div", "mt-panel")
  shell.append(panel)
  if (mode === "schematic") {
    const open = button("", options.onOpenInteraction, "mt-primary")
    panel.append(
      el("div", "mt-heading mt-panel-title", el("h2", "", l10n.t("Interaction"))),
      el("div", "mt-section", open),
    )
    updateEditor = ({ interaction: text }) => {
      open.textContent =
        typeof text === "string" ? l10n.t("Open interaction") : l10n.t("Create interaction")
      open.disabled = text === null
    }
    updateEditor(options)
  } else {
    editor = mountEditor(
      panel,
      mode,
      options,
      () => pick,
      (text) => {
        if (mode === "interaction") {
          settings = text
          compare()
        }
        onEdit(text)
      },
    )
    updateEditor = editor.update
  }

  return {
    update(content) {
      settings = mode === "interaction" ? content.text : (content.interaction ?? undefined)
      load(content.schematic)
      compare()
      updateEditor?.(content)
    },
    dispose() {
      picture?.dispose()
      shell.remove()
    },
  }
}

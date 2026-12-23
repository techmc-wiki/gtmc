import { readConfig } from "@gtmc/microtiming/edit"
import { parseSidecar } from "@gtmc/microtiming/live"
import type { Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { siblingOf, type StudioMode } from "../../src/studio/protocol"
import {
  actionMarks,
  actionOn,
  type ActionTarget,
  type Config,
  editDocument,
  type FileKind,
  message,
  readDocument,
  replaceDocument,
  same,
  simulationPicture,
  type StudioDocument,
  translate,
} from "./document"
import { editAction, interaction } from "./interaction"
import type { Picture } from "./picture"
import { presentation } from "./presentation"
import { mountSimulation, type SimulationPicture } from "./simulation"
import type { Textures } from "./textures"
import { type Branch, branchesOf } from "./timeline"
import {
  button,
  type Conflict,
  type Editor,
  el,
  type Form,
  hint,
  type Place,
  replaceAround,
  tools,
} from "./ui"

// oxlint-disable-next-line import/no-unassigned-import
import "./studio.css"

export interface StudioContent {
  /** Undefined when the file does not exist or fails to load, null when it cannot be looked up. */
  schematic?: Uint8Array | null
  text: string
  /** Undefined when the file does not exist, null when it cannot be looked up. */
  interaction?: string | null
  /**
   * Whether the file of `siblingOf(mode)` exists: undefined until the host has looked, null when it
   * cannot be looked up.
   */
  siblingExists?: boolean | null
}

export interface Studio {
  update(content: StudioContent): void
  /** Draw blocks with textures, or in flat colors without any. The caller disposes of them. */
  texture(textures?: Textures): void
  dispose(): void
}

/** What a presentation needs from the interaction file beside it. */
function readSibling(text?: string | null) {
  const sibling: { offset: Pos; branches?: Branch[]; warning: string } = {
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
      "This presentation needs an interaction file with the same base name before it can be published.",
    )
    return sibling
  }
  try {
    const context = parseSidecar(new TextEncoder().encode(text))
    sibling.offset = context.placementOffset
    if (context.mode === "live") {
      sibling.warning = l10n.t(
        "The interaction uses Free run, which cannot play a presentation. Choose Automatic or Manual in its simulation settings before publishing.",
      )
    } else sibling.branches = branchesOf(context.source)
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

function buildForm(fields: HTMLElement[], apply: () => void) {
  const notice = el("p", "mt-warning")
  notice.setAttribute("role", "status")
  const error = el("p", "mt-error")
  error.setAttribute("role", "alert")
  // VS Code disables form navigation. Run native validation without submitting the form.
  const element = el("form", "mt-stack", ...fields)
  const run = () => {
    error.textContent = ""
    if (element.reportValidity()) apply()
  }
  const submit = button(l10n.t("Apply"), run, "mt-primary")
  const actions = tools(submit)
  element.append(notice, error, actions)
  element.addEventListener("input", () => {
    error.textContent = ""
  })
  element.addEventListener("keydown", (event) => {
    if (event.isComposing || event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) {
      return
    }
    event.preventDefault()
    submit.click()
  })
  function read() {
    const controls = element.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLOutputElement
    >("input, select, textarea, output")
    return JSON.stringify(
      Array.from(controls, (control) =>
        control instanceof HTMLInputElement && ["checkbox", "radio"].includes(control.type)
          ? control.checked
          : control.value,
      ),
    )
  }
  let untouched = read()
  return {
    element,
    notice,
    error,
    actions,
    submit,
    run,
    changed: () => read() !== untouched,
    /** Takes the values the form shows now as the ones it was opened with. */
    settle() {
      untouched = read()
    },
  }
}

interface OpenForm {
  element: HTMLFormElement
  error: HTMLElement
  changed: () => boolean
  settle: () => void
  /** Responds to an outside change of the file or its sibling. */
  outside: (textChanged: boolean) => void
  /** Label of the button that opened the form. */
  opener?: string | null
  /** Absent for the JSON source, which fills the panel instead of standing in the list. */
  spec?: Form
}

function mountEditor(
  panel: HTMLElement,
  kind: FileKind,
  content: StudioContent,
  picture: () => Picture | undefined,
  selected: () => Pos | undefined,
  mark: () => void,
  notify: (text: string) => void,
  switcher: HTMLButtonElement,
) {
  let { text, interaction: siblingText } = content
  let sibling = kind === "presentation" ? readSibling(siblingText) : undefined
  const body = el("div", "mt-body")
  const diagnostic = el("p", "mt-error")
  diagnostic.setAttribute("role", "alert")
  const heading = el("h2", "")
  const source = button(l10n.t("Edit JSON"), () => {
    // Closing a form over an unreadable file opens the source already.
    if (release() && !open) openSource()
  })
  const cancel = button(l10n.t("Cancel"), () => finish())
  const header = el("div", "mt-heading mt-panel-title", heading, tools(switcher, source))
  panel.append(header, diagnostic, body)
  // Marks the place of the open form in a newly built list.
  const slot = el("div", "")
  let open: OpenForm | undefined
  // The file as last read. While `text` cannot be read, the rows around an open form still show it.
  let current: Config = {}
  let readable = false
  let listScroll = 0

  function showError(problem: string) {
    const target = open?.error ?? diagnostic
    target.textContent = problem
    target.scrollIntoView({ block: "nearest" })
  }

  function attempt(run: () => void) {
    try {
      run()
    } catch (error) {
      showError(message(error))
    }
  }

  // Updates also arrive while the user types in another editor. An unfocused page keeps its active
  // element, and focusing a control there would take the keyboard away from that editor.
  function hasFocus() {
    const page = panel.ownerDocument
    return page.hasFocus() && panel.contains(page.activeElement)
  }

  /**
   * Shows the file around the open form, if any. After a local edit the focus stays at its position
   * in the list. When the buttons `moved` for another reason, it has to find the same button again.
   */
  function render(moved: boolean, config?: StudioDocument) {
    const active = panel.ownerDocument.activeElement
    const focused = hasFocus()
    const before = [...panel.querySelectorAll("button")]
    const position = before.findIndex((target) => target === active)
    const name = position < 0 ? "" : identify(before[position])
    let next: StudioDocument
    try {
      next = config ?? readDocument(kind, text)
    } catch (error) {
      readable = false
      if (!open) {
        openSource(error)
        return
      }
      // The rows are out of date now, so none of them may edit the file.
      for (const target of before) {
        if (body.contains(target) && !open.element.contains(target)) target.disabled = true
      }
      diagnostic.textContent = message(error)
      return
    }
    readable = true
    current = next.data
    const editor = editorFor(current, true)
    const fields = sibling ? presentation(editor) : interaction(editor)
    if (sibling?.warning) fields.unshift(el("p", "mt-warning", sibling.warning))
    if (next.warning) {
      fields.unshift(
        el(
          "p",
          "mt-warning",
          l10n.t(
            "The simulator rejects this file. {0}. You can keep editing and fix one problem at a time.",
            next.warning,
          ),
        ),
      )
    }
    heading.textContent =
      kind === "interaction" ? l10n.t("Interaction") : l10n.t("Presentation timeline")
    source.hidden = false
    diagnostic.textContent = ""
    if (open && body.contains(open.element)) {
      // Detaching the form would drop its focus and caret. The browser's scroll anchoring keeps it
      // in view.
      replaceAround(body, el("div", "", ...fields), open.element, slot)
    } else {
      const scroll = panel.scrollTop
      body.replaceChildren(...fields)
      if (open) slot.replaceWith(open.element)
      panel.scrollTop = scroll
    }
    mark()
    if (!focused || panel.contains(active)) return
    const after = [...panel.querySelectorAll("button")]
    let target: HTMLButtonElement | undefined = after[position]
    if (moved && (!target || identify(target) !== name)) {
      const matches = after.filter((other) => identify(other) === name)
      target = matches.length === 1 ? matches[0] : undefined
    }
    target?.focus({ preventScroll: true })
  }

  function close(config?: StudioDocument) {
    open?.spec?.leavePicture?.()
    open = undefined
    render(true, config)
  }

  /** Closes the form and returns the focus to the row at `place`, or to the row it stood for. */
  function finish(place?: Place, config?: StudioDocument) {
    const form = open
    if (!form) return
    const target = place ?? form.spec?.place(current)
    const focused = hasFocus()
    close(config)
    // The file cannot be read, so its source is open now.
    if (open) return
    if (!form.spec) panel.scrollTop = listScroll
    if (!focused) return
    const next = (target && buttonAt(target, form.opener)) ?? source
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: "nearest" })
  }

  /** The button to return to: `label` in the row, else its first action, else that of the list. */
  function buttonAt({ list, key }: Place, label?: string | null) {
    const places = [...body.querySelectorAll<HTMLElement>("[data-place]")]
    const row =
      key === undefined ? undefined : places.find((node) => node.dataset.place === `${list}/${key}`)
    const opener = row && [...row.querySelectorAll("button")].find((b) => b.textContent === label)
    if (opener) return opener
    const scope = row ?? places.find((node) => node.dataset.place === list)
    return scope?.querySelector<HTMLElement>(".mt-heading > button, .mt-item > .mt-tools > button")
  }

  /** Closes an untouched form. A form with changes stays, and the caller has to give up. */
  function release() {
    if (!open) return true
    if (!open.changed()) {
      close()
      return true
    }
    open.element.scrollIntoView({ block: "nearest" })
    showError(l10n.t("Apply or cancel the open form first."))
    return false
  }

  function accept(next: StudioDocument & { text: string }, place?: Place) {
    const changed = next.text !== text
    text = next.text
    if (open) finish(place, next)
    else render(false, next)
    if (changed) notify(text)
  }

  function openFields(spec: Form) {
    let stale = false
    let found: Conflict | undefined
    const form = buildForm([el("h4", "", spec.title), ...spec.fields], () =>
      attempt(() => {
        let place: Place | undefined
        const next = editDocument(kind, text, (draft) => {
          place = spec.save(draft)
        })
        accept(next, place)
      }),
    )
    const { element, actions, submit } = form
    const overwrite = button(l10n.t("Overwrite"), form.run, "mt-danger")
    const reopen = button(l10n.t("Reopen"), () => found?.reopen?.())
    overwrite.hidden = reopen.hidden = true
    actions.append(overwrite, reopen, cancel)
    const { remove } = spec
    const discard =
      remove &&
      button(l10n.t("Remove"), () => remove(editorFor(current, false)), "mt-danger mt-apart")
    if (discard) actions.append(discard)
    element.setAttribute("aria-label", spec.title)
    const active = panel.ownerDocument.activeElement
    open?.spec?.leavePicture?.()
    open = {
      ...form,
      spec,
      opener: panel.contains(active) ? active?.textContent : undefined,
      outside(textChanged) {
        stale ||= textChanged
        // There is nothing to compare an unreadable file with. Apply reports its error.
        found = readable ? spec.conflict(editorFor(current, false)) : undefined
        submit.disabled = found !== undefined
        if (discard) discard.disabled = !readable || found !== undefined
        overwrite.hidden = !found
        reopen.hidden = !found?.reopen
        const general = stale
          ? l10n.t(
              "The file changed outside this form. Apply writes this form’s values over the current file.",
            )
          : ""
        form.notice.textContent = found?.notice ?? general
      },
    }
    render(true)
    const first = element.querySelector<HTMLElement>(
      'input:not([type="radio"]), input:checked, textarea, select',
    )
    ;(first ?? cancel).focus({ preventScroll: true })
    element.scrollIntoView({ block: "nearest" })
  }

  /** What a form starts itself is not `guarded`: it replaces that form, changed or not. */
  function editorFor(data: Config, guarded: boolean): Editor {
    return {
      data,
      branches: sibling?.branches,
      open: open?.spec && { ...open.spec.place(data), slot },
      // A presentation is in simulation coordinates. This is the only place that converts them.
      selected() {
        const pos = selected()
        return pos && sibling ? translate(pos, sibling.offset) : pos
      },
      picture() {
        const shown = picture()
        return shown && sibling ? simulationPicture(shown, sibling.offset) : shown
      },
      current: () => current,
      edit(form) {
        if (guarded && !release()) return false
        openFields(form)
        return true
      },
      change(save) {
        if (guarded && !release()) return
        attempt(() => accept(editDocument(kind, text, save)))
      },
      cancel: () => finish(),
      mark,
    }
  }

  /** Without an error the user asked for the source. With one, the panel cannot show the text. */
  function openSource(error?: unknown) {
    const focused = hasFocus()
    const area = el("textarea", "mt-source")
    area.value = text
    area.required = true
    area.spellcheck = false
    area.setAttribute("aria-label", l10n.t("Configuration JSON"))
    const form = buildForm(
      [
        area,
        hint(
          l10n.t(
            "For schema completions and line diagnostics, use Reopen Editor With… → Text Editor in VS Code.",
          ),
        ),
      ],
      () =>
        attempt(() => {
          const next = text.includes("\r\n") ? area.value.replaceAll("\n", "\r\n") : area.value
          accept(replaceDocument(kind, text, next))
        }),
    )
    listScroll = panel.scrollTop
    heading.textContent = l10n.t("JSON source")
    source.hidden = true
    diagnostic.textContent = error === undefined ? "" : message(error)
    body.replaceChildren(form.element)
    if (error === undefined) form.actions.append(cancel)
    open = {
      ...form,
      outside(textChanged) {
        if (!textChanged) return
        if (form.changed()) {
          form.notice.textContent = l10n.t(
            "The file changed outside this form. Apply replaces the whole file with this JSON.",
          )
          if (!cancel.isConnected) form.actions.append(cancel)
        } else if (error === undefined) {
          area.value = text
          form.settle()
          form.error.textContent = form.notice.textContent = ""
        } else finish()
      },
    }
    panel.scrollTop = 0
    if (error === undefined || focused) area.focus({ preventScroll: true })
  }
  render(true)

  function refreshForm() {
    const form = open
    const untouched = form && !form.changed()
    form?.spec?.refresh?.()
    if (untouched) form.settle()
  }

  return {
    update(next: StudioContent) {
      const textChanged = next.text !== text
      const siblingChanged = sibling !== undefined && next.interaction !== siblingText
      text = next.text
      if (siblingChanged) {
        siblingText = next.interaction
        const later = readSibling(siblingText)
        const shifted = !same(sibling?.offset, later.offset)
        // What the form does in the picture was started with the old offset.
        if (shifted) open?.spec?.leavePicture?.()
        sibling = later
        if (shifted) refreshForm()
      }
      if (!textChanged && !siblingChanged) return
      const form = open
      if (!form || form.spec) render(true)
      form?.outside(textChanged)
    },
    /** Opens the form for a block's action, new or existing. */
    declare(target: ActionTarget) {
      if (release()) editAction(editorFor(current, false), actionOn(current, target), target)
    },
    action: () => open?.spec?.action?.(),
    leavePicture: () => open?.spec?.leavePicture?.(),
    /** The picture appeared, restarted or went away. */
    refresh() {
      refreshForm()
      if (!open || open.spec) render(true)
    },
  }
}

/** Mount a self-contained authoring surface. The host owns the document and undo history. */
export function mountStudio(
  root: HTMLElement,
  options: StudioContent & {
    mode: StudioMode
    onEdit: (text: string) => void
    onOpenSibling: () => void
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
  // The current interaction text, and the one the simulation was started with.
  let settings: string | undefined
  let running: string | undefined
  // `settings` as JSON, undefined while it cannot be read.
  let declared: Config | undefined
  let pick: Pos | undefined
  let target: ActionTarget | undefined
  let picture: SimulationPicture | undefined
  let textures: Textures | undefined
  let editor: ReturnType<typeof mountEditor> | undefined
  const declare = button("", () => target && editor?.declare(target))

  const switcher = button("", options.onOpenSibling, mode === "schematic" ? "mt-primary" : "")
  function offerSibling(exists?: boolean | null) {
    switcher.hidden = exists === undefined
    switcher.disabled = exists === null
    if (siblingOf(mode) === "interaction") {
      switcher.textContent = exists ? l10n.t("Open interaction") : l10n.t("Create interaction")
    } else {
      switcher.textContent = exists ? l10n.t("Open presentation") : l10n.t("Create presentation")
    }
  }
  offerSibling(options.siblingExists)

  function configure(text?: string) {
    settings = text
    try {
      declared = text === undefined ? {} : readConfig(text)
    } catch {
      declared = undefined
    }
  }

  function compare() {
    const changed = settings !== running
    refresh.disabled = !changed
    state.textContent = changed ? l10n.t("Settings changed. Refresh to restart.") : ""
    offer()
    mark()
  }

  function offer() {
    const found = declared && pick && picture?.target(pick)
    target = typeof found === "object" ? found : undefined
    const existing = declared && target && actionOn(declared, target)
    // The panel shows the source of an unreadable file, which has to be repaired first.
    declare.disabled = !target
    declare.textContent = existing === undefined ? l10n.t("Add action") : l10n.t("Edit action")
  }

  function mark() {
    picture?.mark(actionMarks(declared ?? {}, editor?.action()))
  }

  function preview() {
    editor?.leavePicture()
    picture?.dispose()
    picture = pick = undefined
    viewer.replaceChildren()
    if (schematic) {
      running = settings
      try {
        picture = mountSimulation(
          viewer,
          schematic,
          running,
          (pos) => {
            pick = pos
            offer()
          },
          mode === "interaction" ? declare : undefined,
        )
        picture.texture(textures)
      } catch (error) {
        viewer.append(el("p", "mt-error", message(error)))
      }
    }
    compare()
    editor?.refresh()
  }

  function load(next?: Uint8Array | null) {
    if (next === schematic) return
    missing.hidden = next === null
    if (!next) stage.replaceWith(missing)
    else if (!schematic) missing.replaceWith(stage)
    schematic = next
    preview()
  }

  configure(mode === "interaction" ? options.text : (options.interaction ?? undefined))
  load(options.schematic)
  const panel = el("div", "mt-panel")
  shell.append(panel)
  if (mode === "schematic") {
    panel.append(
      el("div", "mt-heading mt-panel-title", el("h2", "", l10n.t("Interaction"))),
      el("div", "mt-section", switcher),
    )
  } else {
    editor = mountEditor(
      panel,
      mode,
      options,
      () => picture,
      () => pick,
      mark,
      (text) => {
        if (mode === "interaction") {
          configure(text)
          compare()
        }
        onEdit(text)
      },
      switcher,
    )
  }

  return {
    update(content) {
      configure(mode === "interaction" ? content.text : (content.interaction ?? undefined))
      load(content.schematic)
      compare()
      editor?.update(content)
      offerSibling(content.siblingExists)
    },
    texture(next) {
      textures = next
      picture?.texture(next)
    },
    dispose() {
      picture?.dispose()
      shell.remove()
    },
  }
}

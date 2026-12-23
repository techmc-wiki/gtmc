// oxlint-disable-next-line import/no-unassigned-import -- Load translations before other modules.
import "./l10n"
import * as l10n from "@vscode/l10n"

import type { StudioRequest, StudioUpdate } from "../src/studio/protocol"
import { mountStudio, type Studio } from "./studio/index"

declare function acquireVsCodeApi(): { postMessage(message: StudioRequest): void }

const host = acquireVsCodeApi()
const sendToHost = host.postMessage.bind(host)
const root = document.getElementById("root")!
const notice = document.createElement("div")
notice.setAttribute("role", "status")
root.before(notice)

// The text and its revision stay in one object, so an edit cannot pair one with a later other.
let source: Extract<StudioUpdate, { type: "document" }> | undefined
let model: Extract<StudioUpdate, { type: "schematic" }> | undefined
let controls: Extract<StudioUpdate, { type: "interaction" }> | undefined
let siblingExists: boolean | null | undefined
let studio: Studio | undefined

function onEdit(text: string) {
  if (!source) return
  source.text = text
  sendToHost({ type: "edit", text, revision: source.revision })
}

function receive({ data }: MessageEvent<StudioUpdate>) {
  switch (data.type) {
    case "document":
      source = data
      break
    case "schematic":
      model = data
      break
    case "interaction":
      controls = data
      break
    case "sibling":
      siblingExists = data.exists
      break
    default:
      return
  }
  if (!source || !model || (source.mode !== "interaction" && !controls)) return
  notice.textContent = [model.error, controls?.error].filter(Boolean).join(" ")
  const content = {
    text: source.text,
    schematic: model.schematic,
    interaction: controls?.interaction,
    siblingExists,
  }
  if (studio) {
    studio.update(content)
    return
  }
  try {
    studio = mountStudio(root, {
      ...content,
      mode: source.mode,
      onEdit,
      onOpenSibling: () => sendToHost({ type: "openSibling" }),
    })
  } catch (error) {
    root.textContent = l10n.t("Could not open the studio: {0}", String(error))
  }
}

// VS Code forwards these keys to the editor, which would revert the file and not the typing.
root.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase()
  if (!(event.ctrlKey || event.metaKey) || event.altKey || (key !== "z" && key !== "y")) return
  const { target } = event
  if (
    !(target instanceof HTMLTextAreaElement) &&
    !(target instanceof HTMLInputElement && target.type !== "checkbox")
  ) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  // On macOS the browser leaves these keys to the application menu, so run the command here.
  document.execCommand(key === "y" || event.shiftKey ? "redo" : "undo")
})

window.addEventListener("message", receive)
window.addEventListener("pagehide", () => {
  window.removeEventListener("message", receive)
  studio?.dispose()
})
sendToHost({ type: "ready" })

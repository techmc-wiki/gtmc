// oxlint-disable-next-line import/no-unassigned-import -- Load translations before other modules.
import "./l10n"
import * as l10n from "@vscode/l10n"

import type { StudioRequest, StudioUpdate } from "../src/studio/protocol"
import { message } from "./studio/document"
import { mountStudio, type Studio } from "./studio/index"
import type { Textures } from "./studio/textures"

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
let textures: Textures | undefined
let textureError: string | undefined
let textureRequest = 0

function onEdit(text: string) {
  if (!source) return
  source.text = text
  sendToHost({ type: "edit", text, revision: source.revision })
}

function report() {
  const errors = [model?.error, controls?.error, textureError]
  notice.textContent = errors.filter(Boolean).join(" ")
}

async function loadTextures(packs: Uint8Array[], error?: string) {
  const request = ++textureRequest
  const errors = [error]
  let next: Textures | undefined
  if (packs.length) {
    try {
      // The renderer and its WebAssembly are far larger than the rest of the studio.
      const renderer = await import("./studio/textures")
      next = await renderer.loadTextures(packs)
      if (next.incomplete) errors.push(l10n.t("Some resource packs could not be read."))
    } catch (error_) {
      console.error(error_)
      errors.push(l10n.t("Could not load block textures: {0}", message(error_)))
    }
  }
  // A later message or the end of the page has replaced this one.
  if (request !== textureRequest) {
    next?.dispose()
    return
  }
  studio?.texture(next)
  textures?.dispose()
  textures = next
  textureError = errors.filter(Boolean).join(" ")
  report()
}

/** Hosts may have to download the packs, so ask only when there is a GPU to draw them with. */
async function requestTextures() {
  if (await navigator.gpu?.requestAdapter()) sendToHost({ type: "textures" })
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
    case "textures":
      void loadTextures(data.packs, data.error)
      return
    default:
      return
  }
  if (!source || !model || (source.mode !== "interaction" && !controls)) return
  report()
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
    studio.texture(textures)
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
  textureRequest++
  studio?.dispose()
  textures?.dispose()
})
sendToHost({ type: "ready" })
void requestTextures()

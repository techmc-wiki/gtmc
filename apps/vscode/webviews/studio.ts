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
    default:
      return
  }
  if (!source || !model || (source.mode !== "interaction" && !controls)) return
  notice.textContent = [model.error, controls?.error].filter(Boolean).join(" ")
  const content = {
    text: source.text,
    schematic: model.schematic,
    interaction: controls?.interaction,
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
      onOpenInteraction: () => sendToHost({ type: "openInteraction" }),
    })
  } catch (error) {
    root.textContent = `Could not open the studio: ${String(error)}`
  }
}

window.addEventListener("message", receive)
window.addEventListener("pagehide", () => {
  window.removeEventListener("message", receive)
  studio?.dispose()
})
sendToHost({ type: "ready" })

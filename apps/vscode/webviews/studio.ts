import { mountStudio } from "@gtmc/microtiming-studio"

import type { StudioRequest, StudioUpdate } from "../src/studio/protocol"

declare function acquireVsCodeApi(): { postMessage(message: StudioRequest): void }

const host = acquireVsCodeApi()
const sendToHost = host.postMessage.bind(host)
const root = document.getElementById("root")!
const notice = document.createElement("div")
notice.setAttribute("role", "status")
root.before(notice)

let source: Extract<StudioUpdate, { type: "document" }> | undefined
let model: Extract<StudioUpdate, { type: "schematic" }> | undefined
let controls: Extract<StudioUpdate, { type: "interaction" }> | undefined
let unmount: (() => void) | undefined

function receive({ data }: MessageEvent<StudioUpdate>) {
  switch (data.type) {
    case "document":
      source = data
      break
    case "schematic":
      model = data
      break
    case "interaction":
      if (controls && controls.interaction === data.interaction && controls.error === data.error) {
        return
      }
      controls = data
      break
    default:
      return
  }
  if (!source || !model || (source.mode !== "interaction" && !controls)) return
  const current = source
  unmount?.()
  unmount = undefined
  notice.textContent = [model.error, controls?.error].filter(Boolean).join(" ")
  try {
    unmount = mountStudio(root, {
      mode: current.mode,
      text: current.text,
      schematic: model.schematic,
      interaction: controls?.interaction,
      onEdit(text) {
        if (current !== source || current.mode === "schematic" || current.text === text) return
        current.text = text
        sendToHost({ type: "edit", text, revision: current.revision })
      },
    })
  } catch (error) {
    root.textContent = `Could not open the studio: ${String(error)}`
  }
}

window.addEventListener("message", receive)
window.addEventListener("pagehide", () => {
  window.removeEventListener("message", receive)
  unmount?.()
})
sendToHost({ type: "ready" })

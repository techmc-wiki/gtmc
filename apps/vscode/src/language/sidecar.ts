import { parsePresentation, parseSidecar, SimError } from "@gtmc/microtiming/live"
import { findNodeAtLocation, findNodeAtOffset, parseTree } from "jsonc-parser"
import * as vscode from "vscode"

import type { Issue } from "./metadata"

const encoder = new TextEncoder()

// Only parse a location tree on error. Let microtiming decide which documents are valid.
function locate(text: string, pointer: string, offset: number | undefined) {
  const root = parseTree(text)
  if (!root) return undefined
  if (offset !== undefined) {
    // The duplicate-key error points just past the second occurrence.
    return findNodeAtOffset(root, offset - 1)
  }
  let node = root
  for (const part of pointer.slice(1).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~")
    const child = findNodeAtLocation(node, [node.type === "array" ? Number(key) : key])
    if (!child) break
    node = child
  }
  // Point at the owning key instead of underlining a whole object for a missing field.
  if ((node.type === "array" || node.type === "object") && node.parent?.type === "property") {
    return node.parent.children?.[0]
  }
  return node
}

type Sidecar =
  | { kind: "interaction"; hasPresentation: () => Promise<boolean> }
  | { kind: "presentation"; readInteraction: () => Promise<Uint8Array | undefined> }

function isLive(bytes: Uint8Array): boolean {
  try {
    return parseSidecar(bytes).mode === "live"
  } catch (error) {
    // An invalid sibling gets its own diagnostics, not errors in this presentation.
    if (error instanceof SimError || error instanceof RangeError) return false
    throw error
  }
}

export async function checkSidecar(text: string, sidecar: Sidecar): Promise<Issue[]> {
  try {
    const bytes = encoder.encode(text)
    if (sidecar.kind === "interaction") {
      if (parseSidecar(bytes).mode === "live" && (await sidecar.hasPresentation())) {
        throw new SimError(
          "E_INTERACTION_SCHEMA",
          vscode.l10n.t(
            "Free run cannot play a presentation. Remove the sibling .presentation.json, or choose Automatic or Manual.",
          ),
          { pointer: "/mode" },
        )
      }
    } else {
      parsePresentation(bytes)
      const interaction = await sidecar.readInteraction()
      if (interaction && isLive(interaction)) {
        throw new SimError(
          "E_INTERACTION_SCHEMA",
          vscode.l10n.t(
            "The sibling interaction uses Free run, which cannot play a presentation. Choose Automatic or Manual there.",
          ),
        )
      }
    }
    return []
  } catch (error) {
    if (error instanceof RangeError) {
      return [
        {
          start: 0,
          end: 1,
          message: vscode.l10n.t("JSON nesting is too deep."),
          code: "E_INTERACTION_JSON",
        },
      ]
    }
    if (!(error instanceof SimError)) throw error
    const pointer = typeof error.details.pointer === "string" ? error.details.pointer : ""
    const at = error.code === "E_INTERACTION_JSON" && / at offset (\d+)$/.exec(error.message)
    const offset = at ? Number(at[1]) : undefined
    const node = pointer ? locate(text, pointer, offset) : undefined
    const start = node?.offset ?? Math.min(offset ?? 0, Math.max(0, text.length - 1))
    const message = error.message.slice(error.code.length + 2)
    return [
      {
        start,
        end: start + (node?.parent ? node.length : 1),
        code: error.code,
        message: pointer ? `${pointer}: ${message}` : message,
      },
    ]
  }
}

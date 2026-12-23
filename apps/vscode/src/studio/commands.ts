import {
  decodeLitematic,
  initSidecar,
  parsePresentation,
  parseSidecar,
} from "@gtmc/microtiming/live"
import * as vscode from "vscode"

import {
  hasSiblings,
  openDocument,
  optional,
  readInteraction,
  readSchematic,
  selectSource,
  studioFiles,
} from "./files"
import type { StudioMode } from "./protocol"

const encoder = new TextEncoder()

function encodeConfig(value: string | object) {
  return encoder.encode(typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n")
}

export async function exists(uri: vscode.Uri) {
  return (
    openDocument(uri) !== undefined || (await optional(vscode.workspace.fs.stat(uri))) !== undefined
  )
}

async function create(files: Record<StudioMode, vscode.Uri>, mode: "interaction" | "presentation") {
  const existing = mode === "presentation" ? await readInteraction(files.interaction) : undefined
  let contents: Uint8Array
  if (existing !== undefined) {
    contents = encodeConfig(existing)
  } else {
    if (mode === "presentation") {
      const choice = await vscode.window.showInformationMessage(
        vscode.l10n.t(
          "This schematic has no interaction. Create the interaction and its presentation together?",
        ),
        { modal: true },
        vscode.l10n.t("Create Both"),
      )
      if (!choice) return false
    }
    const init = initSidecar(await readSchematic(files.schematic))
    contents = encodeConfig(init.sidecar)
    if (!init.actions.length) {
      // A graph with no usable action at its root cannot compile. Live mode can run without clicks.
      if (mode === "presentation" || (await exists(files.presentation))) {
        throw new Error(
          vscode.l10n.t(
            "A presentation needs a usable input. Add a button, lever or other control to the schematic.",
          ),
        )
      }
      contents = encodeConfig({ mode: "live", bounds: parseSidecar(contents).bounds, actions: {} })
    }
  }

  const sidecar = parseSidecar(contents)
  const edits = new vscode.WorkspaceEdit()
  if (existing === undefined) edits.createFile(files.interaction, { contents, overwrite: false })
  if (mode === "presentation") {
    if (sidecar.mode !== "graph") {
      throw new Error(
        vscode.l10n.t(
          "This interaction uses Free run, which cannot play a presentation. Choose Automatic or Manual first.",
        ),
      )
    }
    const root = sidecar.nodes.get(sidecar.defaultRoot)
    const first = root?.kind === "root" ? root.on.keys().next().value : sidecar.explore?.[0]
    const action = first && sidecar.actions.get(first)
    if (!action) {
      throw new Error(vscode.l10n.t("The interaction needs an action at its starting state."))
    }
    const { min, max } = sidecar.bounds
    if (action.at.some((value, axis) => value < min[axis] || value > max[axis])) {
      throw new Error(vscode.l10n.t('The input "{0}" is outside the interaction bounds.', first))
    }
    // Existing interactions can be stale. Check the declared input in schematic coordinates.
    if (existing !== undefined) {
      const { regions } = decodeLitematic(await readSchematic(files.schematic))
      const present = regions.some((region) =>
        action.at.every((coordinate, axis) => {
          const index = coordinate - sidecar.placementOffset[axis] - region.min[axis]
          return index >= 0 && index < region.size[axis]
        }),
      )
      if (!present) {
        throw new Error(vscode.l10n.t('The input "{0}" is outside this schematic.', first))
      }
    }
    // Outlines use simulation coordinates. Tick zero exists on every branch.
    const presentation = encodeConfig({
      intro: [],
      cues: [{ at: { gameTick: 0 }, outline: { pos: action.at, color: "input" } }],
      branches: {},
    })
    parsePresentation(presentation)
    edits.createFile(files.presentation, { contents: presentation, overwrite: false })
  }
  if (!(await vscode.workspace.applyEdit(edits))) {
    throw new Error(
      vscode.l10n.t(
        "Could not create the configuration. Check that the destination is writable and does not already exist.",
      ),
    )
  }
  return true
}

/** Open a studio editor, creating its file first when needed. Reports errors itself. */
export async function openStudio(
  source: vscode.Uri,
  mode: StudioMode,
  options?: vscode.TextDocumentShowOptions,
): Promise<boolean> {
  try {
    const files = studioFiles(source)
    if (files[mode] !== source && !hasSiblings(source)) {
      throw new Error(
        vscode.l10n.t("This is a version from Source Control. Open the file from Explorer first."),
      )
    }
    if (mode !== "schematic" && !(await exists(files[mode])) && !(await create(files, mode))) {
      return false
    }
    await vscode.commands.executeCommand("vscode.openWith", files[mode], `gtmc.${mode}`, options)
    return true
  } catch (error) {
    void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
    return false
  }
}

export function studioCommand(command: string, mode: StudioMode) {
  return vscode.commands.registerCommand(command, async (uri?: vscode.Uri) => {
    const source = await selectSource(uri)
    if (source) await openStudio(source, mode)
  })
}

import { LIMITS } from "@gtmc/microtiming/live"
import * as vscode from "vscode"

import type { StudioMode } from "./protocol"

const extension = /\.(?:litematic|interaction\.json|presentation\.json)$/i

export function studioFiles(uri: vscode.Uri): Record<StudioMode, vscode.Uri> {
  const suffix = extension.exec(uri.path)?.[0]
  if (!suffix) {
    throw new Error(
      vscode.l10n.t("Select a .litematic, .interaction.json or .presentation.json file."),
    )
  }
  const base = uri.path.slice(0, -suffix.length)
  const sibling = (ending: string) =>
    suffix.toLowerCase() === ending ? uri : uri.with({ path: base + ending })
  return {
    schematic: sibling(".litematic"),
    interaction: sibling(".interaction.json"),
    presentation: sibling(".presentation.json"),
  }
}

/**
 * Source Control names one version of one file in the query. Changing the path of such a URI still
 * reads that file, so its siblings cannot be looked up.
 */
export function hasSiblings(uri: vscode.Uri) {
  return !uri.query
}

export async function selectSource(uri?: vscode.Uri) {
  if (uri) return uri
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
  if (
    (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText) &&
    extension.test(input.uri.path)
  ) {
    return input.uri
  }
  const selection = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { [vscode.l10n.t("Litematica schematic")]: ["litematic"] },
    title: vscode.l10n.t("Choose a schematic"),
  })
  return selection?.[0]
}

export async function optional<T>(read: Thenable<T>): Promise<T | undefined> {
  try {
    return await read
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === "FileNotFound") return undefined
    throw error
  }
}

export function openDocument(uri: vscode.Uri) {
  const key = uri.toString()
  return vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === key)
}

async function readAsset(uri: vscode.Uri, limit: number) {
  const { size } = await vscode.workspace.fs.stat(uri)
  if (size > limit) {
    throw new Error(vscode.l10n.t("{0} exceeds the {1} byte import limit.", uri.path, limit))
  }
  return vscode.workspace.fs.readFile(uri)
}

export function readSchematic(uri: vscode.Uri) {
  return readAsset(uri, LIMITS.blueprintBytes)
}

export async function readInteraction(uri: vscode.Uri) {
  const doc = openDocument(uri)
  if (doc) return doc.getText()
  const bytes = await optional(readAsset(uri, LIMITS.sidecarBytes))
  return bytes && new TextDecoder("utf-8", { fatal: true }).decode(bytes)
}

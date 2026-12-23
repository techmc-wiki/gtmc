import * as vscode from "vscode"

import { configureWebview } from "../webview"
import { exists, openStudio, studioCommand } from "./commands"
import { StudioEdits } from "./edits"
import { hasSiblings, readInteraction, readSchematic, studioFiles } from "./files"
import { siblingOf, type StudioMode, type StudioUpdate } from "./protocol"
import { TexturePacks } from "./textures"

class StudioDocument implements vscode.CustomDocument {
  readonly watcher: vscode.FileSystemWatcher

  constructor(readonly uri: vscode.Uri) {
    // Match exact URIs in the listener: the base name itself may contain glob metacharacters.
    const folder = vscode.Uri.joinPath(uri, "..")
    this.watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, "*"))
  }

  dispose() {
    this.watcher.dispose()
  }
}

/** The tab showing only this schematic. A diff has none, and must keep its plain viewer. */
function schematicTab({ uri }: StudioDocument) {
  const key = uri.toString()
  return vscode.window.tabGroups.all
    .map((tabs) => tabs.activeTab)
    .find((tab) => tab?.input instanceof vscode.TabInputCustom && tab.input.uri.toString() === key)
}

/** Continue in the interaction editor, which shows the same schematic and owns save and undo. */
async function replaceWithInteraction(source: StudioDocument, panel: vscode.WebviewPanel) {
  const tab = schematicTab(source)
  const opened = await openStudio(source.uri, "interaction", {
    viewColumn: tab?.group.viewColumn,
    preview: tab?.isPreview,
    preserveFocus: !panel.active,
  })
  if (opened && tab) panel.dispose()
  return opened
}

function resolveStudio(
  extensionUri: vscode.Uri,
  textures: TexturePacks,
  panel: vscode.WebviewPanel,
  mode: StudioMode,
  source: StudioDocument,
  document?: vscode.TextDocument,
) {
  const files = studioFiles(source.uri)
  const siblings = hasSiblings(source.uri)
  const { webview } = panel
  let disposed = false
  let ready = false
  let opening = false
  function send(message: StudioUpdate) {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- VS Code Webview has no target origin.
    if (!disposed && ready) void webview.postMessage(message)
  }
  const edits =
    document &&
    new StudioEdits(document, (text, revision) => {
      send({ type: "document", mode, text, revision })
    })

  // A slower read must not roll back a later change, including deletion of a sibling.
  let schematicRequest = 0
  async function loadSchematic() {
    if (mode !== "schematic" && !siblings) {
      send({
        type: "schematic",
        schematic: null,
        error: vscode.l10n.t(
          "This version from Source Control is shown without its schematic. Open the file from Explorer to preview it.",
        ),
      })
      return
    }
    const request = ++schematicRequest
    try {
      const schematic = await readSchematic(files.schematic)
      if (request === schematicRequest) send({ type: "schematic", schematic })
    } catch (error) {
      if (request === schematicRequest) {
        send({
          type: "schematic",
          error: vscode.l10n.t("Cannot load {0}: {1}", files.schematic.path, String(error)),
        })
      }
    }
  }

  // Only a missing file counts as absent. After any other failure, opening the sibling looks it up
  // again and reports the error.
  function offerSibling(found: boolean | null) {
    send({ type: "sibling", exists: found })
  }

  let interactionRequest = 0
  async function loadInteraction() {
    if (!siblings) {
      offerSibling(null)
      send({ type: "interaction", interaction: null })
      return
    }
    const request = ++interactionRequest
    try {
      const interaction = await readInteraction(files.interaction)
      if (request !== interactionRequest) return
      const error =
        interaction === undefined && mode === "presentation"
          ? vscode.l10n.t(
              "Missing {0}. Create the interaction to preview this presentation.",
              files.interaction.path,
            )
          : undefined
      offerSibling(interaction !== undefined)
      send({ type: "interaction", interaction, error })
    } catch (error) {
      if (request !== interactionRequest) return
      offerSibling(true)
      send({
        type: "interaction",
        error: vscode.l10n.t("Cannot load {0}: {1}", files.interaction.path, String(error)),
      })
    }
  }

  let presentationRequest = 0
  async function findPresentation() {
    const request = ++presentationRequest
    const found = siblings ? await exists(files.presentation).catch(() => true) : null
    if (request === presentationRequest) offerSibling(found)
  }
  // The interaction is the sibling of the other two editors, which read it anyway.
  const loadSibling = mode === "interaction" ? findPresentation : loadInteraction
  const siblingMode = siblingOf(mode)

  let texturesRequest = 0
  async function loadTextures() {
    const request = ++texturesRequest
    const loaded = await textures.load(source.uri)
    if (request === texturesRequest) send({ type: "textures", ...loaded })
  }

  /** Both editors stay open, so the one left behind keeps its view and any unapplied input. */
  function openSibling() {
    if (mode === "schematic") return replaceWithInteraction(source, panel)
    return openStudio(source.uri, siblingMode, { viewColumn: panel.viewColumn, preview: false })
  }

  const schematicKey = files.schematic.toString()
  const siblingKey = files[siblingMode].toString()
  function changed(uri: vscode.Uri) {
    if (!ready) return
    const key = uri.toString()
    if (key === schematicKey) void loadSchematic()
    if (key === siblingKey) void loadSibling()
  }

  const listeners = [
    source.watcher.onDidCreate(changed),
    source.watcher.onDidChange(changed),
    source.watcher.onDidDelete(changed),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (!event.contentChanges.length) return
      if (event.document === document) edits?.changed()
      else changed(event.document.uri)
    }),
    vscode.workspace.onDidCloseTextDocument((closed) => changed(closed.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      // Until the webview asks, it may be unable to draw textures at all.
      if (!texturesRequest) return
      const settings = ["gtmc.vanillaTextures", "gtmc.redstoneDisplay", "gtmc.resourcePacks"]
      if (settings.some((key) => event.affectsConfiguration(key, source.uri))) void loadTextures()
    }),
    webview.onDidReceiveMessage((message: unknown) => {
      if (!message || typeof message !== "object" || !("type" in message)) return
      if (message.type === "ready") {
        ready = true
        if (edits) edits.sync()
        else send({ type: "document", mode, text: "", revision: 0 })
        void loadSchematic()
        void loadSibling()
      } else if (message.type === "textures" && ready) {
        void loadTextures()
      } else if (message.type === "openSibling" && !opening) {
        opening = true
        void openSibling().then(() => {
          opening = false
        })
      } else if (
        message.type === "edit" &&
        ready &&
        edits &&
        "text" in message &&
        typeof message.text === "string" &&
        "revision" in message &&
        typeof message.revision === "number"
      ) {
        void edits.edit(message.text, message.revision)
      }
    }),
  ]
  panel.onDidDispose(() => {
    disposed = true
    for (const listener of listeners) listener.dispose()
    // VS Code owns the binary CustomDocument. Text panels own their individual file watchers.
    if (document) source.dispose()
  })
  configureWebview(webview, extensionUri, "studio")
}

export function registerStudio(context: vscode.ExtensionContext) {
  const textures = new TexturePacks(context.globalStorageUri)
  const binary: vscode.CustomReadonlyEditorProvider<StudioDocument> = {
    openCustomDocument: (uri) => new StudioDocument(uri),
    async resolveCustomEditor(source, panel) {
      // The viewer works without the interaction, so a failed lookup must not keep it closed.
      const found =
        hasSiblings(source.uri) &&
        (await exists(studioFiles(source.uri).interaction).catch(() => false))
      if (found && schematicTab(source) && (await replaceWithInteraction(source, panel))) return
      resolveStudio(context.extensionUri, textures, panel, "schematic", source)
    },
  }
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider("gtmc.schematic", binary),
    studioCommand("gtmc.openSchematic", "schematic"),
    studioCommand("gtmc.createInteraction", "interaction"),
    studioCommand("gtmc.createPresentation", "presentation"),
  )
  for (const mode of ["interaction", "presentation"] as const) {
    const editor: vscode.CustomTextEditorProvider = {
      resolveCustomTextEditor(document, panel) {
        const source = new StudioDocument(document.uri)
        resolveStudio(context.extensionUri, textures, panel, mode, source, document)
      },
    }
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(`gtmc.${mode}`, editor, {
        // Authors switch between the two editors. A hidden one keeps its view and open form.
        webviewOptions: { retainContextWhenHidden: true },
      }),
    )
  }
}

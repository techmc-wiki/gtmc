import * as vscode from "vscode"

import { type ArticleLocation, articleLocation } from "../location"
import { configureWebview } from "../webview"
import type { Asset, PreviewRequest, PreviewResponse } from "./messages"

export function resolveAsset(
  { root, path: article }: ArticleLocation,
  asset: Asset,
): vscode.Uri | undefined {
  if (typeof asset?.path !== "string") return
  // asWebviewUri passes HTTP(S) through unchanged rather than serving a workspace resource.
  if (!root || root.scheme === "http" || root.scheme === "https") return
  let path: string
  try {
    path = decodeURIComponent(asset.path.trim().split(/[?#]/, 1)[0] ?? "")
  } catch {
    return
  }
  // Reject authorities, schemes, alternate separators and multiply encoded path segments.
  if (path.startsWith("//") || /[:\\\p{Cc}]|%[\da-f]{2}/iu.test(path)) return
  if (asset.kind === "image") {
    if (!/\.(?:apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(path)) return
  } else if (asset.kind !== "embed" && asset.kind !== "link") {
    return
  } else if (!/\.litematic$/i.test(path)) {
    return
  }

  // Litematica directives are relative to the Articles repository, unlike Markdown links.
  const parts =
    asset.kind === "embed" || path.startsWith("/") ? [] : article.split("/").slice(0, -1)
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") {
      if (asset.kind === "embed" || !parts.length) return
      parts.pop()
    } else {
      parts.push(part)
    }
  }
  if (asset.kind === "embed" && parts[0] === "articles") parts.shift()
  return vscode.Uri.joinPath(root, parts.join("/"))
}

function createPreview(
  extensionUri: vscode.Uri,
  document: vscode.TextDocument,
): vscode.WebviewPanel {
  const location = articleLocation(document.uri)
  const { root } = location
  const panel = vscode.window.createWebviewPanel(
    "gtmc.preview",
    vscode.l10n.t(
      "GTMC Preview: {0}",
      document.uri.path.slice(document.uri.path.lastIndexOf("/") + 1),
    ),
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
  )
  const { webview } = panel
  const schematics = new Map<number, vscode.Uri>()
  let timer: ReturnType<typeof setTimeout> | undefined

  function post(message: PreviewResponse): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- VS Code Webview has no target origin.
    void webview.postMessage(message)
  }

  function render(): void {
    clearTimeout(timer)
    schematics.clear()
    post({ type: "render", version: document.version, markdown: document.getText() })
  }

  const listeners = vscode.Disposable.from(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document !== document || !event.contentChanges.length || !panel.visible) return
      clearTimeout(timer)
      timer = setTimeout(render, 180)
    }),
    vscode.workspace.onDidCloseTextDocument((closed) => {
      if (closed === document) panel.dispose()
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      if (articleLocation(document.uri).root?.toString() !== root?.toString()) {
        panel.dispose()
      }
    }),
    webview.onDidReceiveMessage(async (message: PreviewRequest) => {
      if (message?.type === "ready") {
        // A hidden webview may have been discarded and recreated by VS Code.
        render()
        return
      }
      if (message?.version !== document.version) return
      if (message.type === "resolve" && Array.isArray(message.assets)) {
        schematics.clear()
        const assets = message.assets.map((asset, index): string | true | null => {
          const uri = resolveAsset(location, asset)
          if (!uri) return null
          if (asset.kind === "image") return webview.asWebviewUri(uri).toString()
          schematics.set(index, uri)
          return true
        })
        post({ type: "resolved", version: document.version, assets })
      } else if (message.type === "open") {
        // Only open a validated reference from this exact revision, never a webview-supplied URI.
        const uri = schematics.get(message.index)
        if (!uri) return
        try {
          await vscode.commands.executeCommand("vscode.openWith", uri, "gtmc.schematic")
        } catch (error) {
          void vscode.window.showErrorMessage(
            vscode.l10n.t("Could not open schematic: {0}", String(error)),
          )
        }
      }
    }),
  )
  panel.onDidDispose(() => {
    clearTimeout(timer)
    listeners.dispose()
  })
  configureWebview(webview, extensionUri, "preview", root)
  return panel
}

export function registerPreview(context: vscode.ExtensionContext): void {
  const panels = new Map<vscode.TextDocument, vscode.WebviewPanel>()
  context.subscriptions.push(
    vscode.commands.registerCommand("gtmc.preview", () => {
      const document = vscode.window.activeTextEditor?.document
      if (!document || document.languageId !== "markdown") {
        void vscode.window.showInformationMessage(
          vscode.l10n.t("Open a Markdown article to preview it."),
        )
        return
      }
      const existing = panels.get(document)
      if (existing) {
        existing.reveal(vscode.ViewColumn.Beside, true)
        return
      }
      const panel = createPreview(context.extensionUri, document)
      panels.set(document, panel)
      panel.onDidDispose(() => panels.delete(document))
    }),
    {
      dispose: () => {
        for (const panel of panels.values()) panel.dispose()
      },
    },
  )
}

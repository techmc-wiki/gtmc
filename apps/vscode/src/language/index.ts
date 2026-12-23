import { LIMITS } from "@gtmc/microtiming/live"
import * as vscode from "vscode"

import { openDocument, optional, studioFiles } from "../studio/files"
import { analyzeArticle, type Article } from "./article"
import { complete, insertPath } from "./completions"
import type { Issue } from "./metadata"
import { checkSidecar } from "./sidecar"

function articleLocation(uri: vscode.Uri) {
  let root = vscode.workspace.getWorkspaceFolder(uri)?.uri
  let path = root
    ? uri.path.slice(root.path.length).replace(/^\//, "")
    : uri.path.slice(uri.path.lastIndexOf("/") + 1)
  if (root && path.startsWith("content/articles/")) {
    root = vscode.Uri.joinPath(root, "content", "articles")
    path = path.slice("content/articles/".length)
  }
  return {
    root,
    path,
    inArticles: !!root && /\/articles\/?$/i.test(root.path) && !path.startsWith("."),
  }
}

const isSidecar = (uri: vscode.Uri) => /\.(?:interaction|presentation)\.json$/i.test(uri.path)

async function inspectSidecar(document: vscode.TextDocument) {
  const { uri } = document
  const files = studioFiles(uri)
  const canRead = uri.scheme === "file" || !!vscode.workspace.getWorkspaceFolder(uri)
  if (files.interaction === uri) {
    return checkSidecar(document.getText(), {
      kind: "interaction",
      async hasPresentation() {
        if (openDocument(files.presentation)) return true
        if (!canRead) return false
        const stat = await optional(vscode.workspace.fs.stat(files.presentation))
        return !!stat && (stat.type & vscode.FileType.File) !== 0
      },
    })
  }
  return checkSidecar(document.getText(), {
    kind: "presentation",
    async readInteraction() {
      const interaction = openDocument(files.interaction)
      if (interaction) return new TextEncoder().encode(interaction.getText())
      if (!canRead) return
      const stat = await optional(vscode.workspace.fs.stat(files.interaction))
      if (!stat || stat.size > LIMITS.sidecarBytes) return
      return optional(vscode.workspace.fs.readFile(files.interaction))
    },
  })
}

function diagnostic(document: vscode.TextDocument, issue: Issue) {
  const range = new vscode.Range(document.positionAt(issue.start), document.positionAt(issue.end))
  const result = new vscode.Diagnostic(range, issue.message, vscode.DiagnosticSeverity.Error)
  result.source = "GTMC"
  result.code = issue.code
  return result
}

export function registerLanguage(context: vscode.ExtensionContext): void {
  const diagnostics = vscode.languages.createDiagnosticCollection("gtmc")
  const pending = new Map<vscode.TextDocument, () => void>()
  const cache = new WeakMap<
    vscode.TextDocument,
    { version: number; article: Article | undefined }
  >()

  function articleFor(document: vscode.TextDocument) {
    const current = cache.get(document)
    if (current?.version === document.version) return current.article
    const { path, inArticles } = articleLocation(document.uri)
    const article = analyzeArticle(path, document.getText(), inArticles)
    cache.set(document, { version: document.version, article })
    return article
  }

  function schedule(document: vscode.TextDocument) {
    if (document.isClosed || (document.languageId !== "markdown" && !isSidecar(document.uri))) {
      return
    }
    pending.get(document)?.()
    const timer = setTimeout(() => void update(), 200)
    const cancel = () => clearTimeout(timer)
    pending.set(document, cancel)

    async function update() {
      try {
        const issues = isSidecar(document.uri)
          ? await inspectSidecar(document)
          : articleFor(document)?.issues
        // Either file in a sidecar pair can change while a virtual file system read is pending.
        if (pending.get(document) !== cancel || document.isClosed) return
        if (issues?.length) {
          diagnostics.set(
            document.uri,
            issues.map((issue) => diagnostic(document, issue)),
          )
        } else diagnostics.delete(document.uri)
      } catch (error) {
        if (pending.get(document) !== cancel) return
        diagnostics.delete(document.uri)
        console.error("GTMC could not validate the document", error)
      } finally {
        if (pending.get(document) === cancel) pending.delete(document)
      }
    }
  }

  function scheduleSibling(uri: vscode.Uri) {
    if (!isSidecar(uri)) return
    const files = studioFiles(uri)
    const sibling = openDocument(files.interaction === uri ? files.presentation : files.interaction)
    if (sibling) schedule(sibling)
  }

  function changed(document: vscode.TextDocument) {
    schedule(document)
    scheduleSibling(document.uri)
  }

  const provider: vscode.CompletionItemProvider = {
    async provideCompletionItems(document, position, token, trigger) {
      const line = document.lineAt(position.line).text
      const prefix = line.slice(0, position.character)
      if (trigger.triggerCharacter === " " && !/(?:java\s|^translates:|^\s+src:)/i.test(prefix)) {
        return
      }
      const article = articleFor(document)
      if (!article) return
      const plan = complete(
        article,
        prefix,
        document.offsetAt(position),
        line.charAt(position.character),
        trigger.triggerCharacter,
      )
      if (!plan) return
      const range = new vscode.Range(document.positionAt(plan.start), position)
      if ("items" in plan) {
        return plan.items.map(({ label, body }) => {
          const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Snippet)
          item.range = range
          item.insertText = new vscode.SnippetString(body)
          return item
        })
      }
      const { root, path } = articleLocation(document.uri)
      if (!root || token.isCancellationRequested) return
      const candidates = await vscode.workspace.findFiles(
        new vscode.RelativePattern(root, plan.glob),
        "**/{.git,.github,node_modules}/**",
        undefined,
        token,
      )
      if (token.isCancellationRequested || document.isClosed) return
      const items: vscode.CompletionItem[] = []
      for (const candidate of candidates) {
        const target = candidate.path.slice(root.path.length).replace(/^\//, "")
        const insert = insertPath(plan, path, target)
        if (!insert) continue
        const item = new vscode.CompletionItem(target, vscode.CompletionItemKind.File)
        item.range = range
        item.insertText = insert
        item.filterText = insert.trimStart()
        items.push(item)
      }
      return items
    },
  }

  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{interaction,presentation}.json")
  context.subscriptions.push(
    diagnostics,
    watcher,
    watcher.onDidCreate(scheduleSibling),
    watcher.onDidChange(scheduleSibling),
    watcher.onDidDelete(scheduleSibling),
    vscode.languages.registerCompletionItemProvider(
      "markdown",
      provider,
      ":",
      "[",
      "(",
      "|",
      "!",
      "{",
      "=",
      '"',
      "'",
      " ",
    ),
    vscode.workspace.onDidOpenTextDocument(changed),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length) changed(document)
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      pending.get(document)?.()
      pending.delete(document)
      cache.delete(document)
      diagnostics.delete(document.uri)
      scheduleSibling(document.uri)
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      for (const document of vscode.workspace.textDocuments) {
        cache.delete(document)
        schedule(document)
      }
    }),
    new vscode.Disposable(() => {
      for (const cancel of pending.values()) cancel()
      pending.clear()
    }),
  )
  for (const document of vscode.workspace.textDocuments) schedule(document)
}

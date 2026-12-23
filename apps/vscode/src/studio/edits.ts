import * as vscode from "vscode"

// Keep cursors and ranges outside the changed span intact in other editors of this document.
function replacement(document: vscode.TextDocument, before: string, after: string) {
  const limit = Math.min(before.length, after.length)
  let start = 0
  while (start < limit && before[start] === after[start]) start++
  let tail = 0
  while (
    tail < limit - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++
  }
  // VS Code expands ranges that split a surrogate pair. Include both halves in the inserted text too.
  if (start && /[\uD800-\uDBFF]/.test(before[start - 1])) start--
  if (tail && /[\uDC00-\uDFFF]/.test(before[before.length - tail])) tail--
  const edit = new vscode.WorkspaceEdit()
  const range = new vscode.Range(
    document.positionAt(start),
    document.positionAt(before.length - tail),
  )
  edit.replace(document.uri, range, after.slice(start, after.length - tail))
  return edit
}

/** One binding per panel. Only an external edit, undo/redo or rejection invalidates the UI revision. */
export class StudioEdits {
  private revision = 0
  private submitted?: string
  private queued?: string

  constructor(
    private readonly document: vscode.TextDocument,
    private readonly send: (text: string, revision: number) => void,
  ) {}

  sync() {
    this.send(this.queued ?? this.submitted ?? this.document.getText(), this.revision)
  }

  changed() {
    if (this.submitted !== undefined && this.document.getText() === this.submitted) {
      // The originating controls already show this value. Remounting would lose their focus.
      this.submitted = undefined
      const next = this.queued
      this.queued = undefined
      if (next !== undefined) void this.edit(next, this.revision)
      return
    }
    this.reset()
  }

  private reset() {
    this.submitted = this.queued = undefined
    this.revision++
    this.sync()
  }

  async edit(text: string, revision: number) {
    if (revision !== this.revision || this.document.isClosed) return
    if (this.submitted !== undefined) {
      // An edit is in flight. Each message is the full result of all preceding local changes.
      this.queued = text
      return
    }
    const before = this.document.getText()
    const eol = this.document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n"
    const after = text.replaceAll(/\r\n?|\n/g, eol)
    if (before === after) return
    this.submitted = after
    try {
      const applied = await vscode.workspace.applyEdit(replacement(this.document, before, after))
      if (!applied) throw new Error(vscode.l10n.t("VS Code rejected the edit."))
    } catch (error) {
      if (this.revision !== revision || this.document.isClosed) return
      this.reset()
      void vscode.window.showErrorMessage(
        vscode.l10n.t("Could not edit the configuration: {0}", String(error)),
      )
    }
  }
}

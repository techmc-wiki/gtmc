import { beforeEach, expect, it, vi } from "vite-plus/test"
import * as vscode from "vscode"

import { StudioEdits } from "./edits"

// Only the extension host provides this module. The installed package has types alone.
vi.mock("vscode", () => {
  class Position {
    constructor(
      readonly line: number,
      readonly character: number,
    ) {}
  }
  class Range {
    constructor(
      readonly start: Position,
      readonly end: Position,
    ) {}
  }
  class WorkspaceEdit {
    private readonly changes: [unknown, { range: Range; newText: string }[]][] = []

    replace(uri: unknown, range: Range, newText: string) {
      this.changes.push([uri, [{ range, newText }]])
    }

    entries() {
      return this.changes
    }
  }
  return {
    EndOfLine: { LF: 1, CRLF: 2 },
    Position,
    Range,
    Uri: { file: (path: string) => ({ path }) },
    WorkspaceEdit,
    l10n: {
      t: (message: string, ...args: unknown[]) =>
        message.replaceAll(/\{(\d+)\}/g, (_, index) => String(args[Number(index)])),
    },
    window: { showErrorMessage: vi.fn() },
    workspace: { applyEdit: vi.fn() },
  }
})

beforeEach(() => {
  vi.resetAllMocks()
})

interface EditRequest {
  edit: vscode.WorkspaceEdit
  resolve: (applied: boolean) => void
  reject: (reason: Error) => void
}

function unused(): never {
  throw new Error("The fake document does not model this member.")
}

/** An open document and its UI. `accept` and `refuse` complete the oldest `applyEdit` call. */
function open(initial: string, eol = vscode.EndOfLine.LF) {
  const newline = eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n"
  let text = initial
  let closed = false
  const document: vscode.TextDocument = {
    uri: vscode.Uri.file("/lever.interaction.json"),
    fileName: "/lever.interaction.json",
    languageId: "json",
    encoding: "utf8",
    eol,
    isUntitled: false,
    get isClosed() {
      return closed
    },
    get isDirty() {
      return unused()
    },
    get version() {
      return unused()
    },
    get lineCount() {
      return unused()
    },
    getText: () => text,
    positionAt(offset) {
      // Like VS Code, an offset between CR and LF belongs to the end of the line.
      const lines = text.slice(0, offset).replace(/\r$/, "").split(newline)
      return new vscode.Position(lines.length - 1, lines[lines.length - 1].length)
    },
    offsetAt({ line, character }) {
      const preceding = text.split(newline).slice(0, line)
      return preceding.reduce((offset, { length }) => offset + length + newline.length, character)
    },
    lineAt: unused,
    save: unused,
    getWordRangeAtPosition: unused,
    validateRange: unused,
    validatePosition: unused,
  }

  const requests: EditRequest[] = []
  vi.mocked(vscode.workspace.applyEdit).mockImplementation((edit) => {
    const { promise, resolve, reject } = Promise.withResolvers<boolean>()
    requests.push({ edit, resolve, reject })
    return promise
  })

  const updates: { text: string; revision: number }[] = []
  const edits = new StudioEdits(document, (updated, revision) => {
    updates.push({ text: updated, revision })
  })
  edits.sync()
  const [{ revision }] = updates.splice(0)

  /** Every text the document has held since it was opened. */
  const texts: string[] = []
  /** The text that each accepted edit replaced. */
  const replaced: string[] = []

  function write(next: string) {
    text = next
    texts.push(next)
    edits.changed()
  }

  function take() {
    const request = requests.shift()
    if (!request) throw new Error("No edit is in flight.")
    return request
  }

  return {
    edits,
    /** The revision the UI received when it opened. */
    revision,
    requests,
    texts,
    replaced,
    updates,
    /** Another editor, undo or redo changes the document. */
    write,
    close() {
      closed = true
    },
    accept() {
      const { edit, resolve } = take()
      const [[, [{ range, newText }]]] = edit.entries()
      const start = document.offsetAt(range.start)
      const end = document.offsetAt(range.end)
      replaced.push(text.slice(start, end))
      // VS Code reports the change before `applyEdit` resolves.
      write(text.slice(0, start) + newText + text.slice(end))
      resolve(true)
    },
    refuse(error?: Error) {
      const { resolve, reject } = take()
      if (error) reject(error)
      else resolve(false)
    },
    /** Expects one update that invalidates the opening revision, and returns the new revision. */
    invalidated(expected: string) {
      expect(updates).toEqual([{ text: expected, revision: expect.any(Number) }])
      const [update] = updates
      expect(update.revision).not.toBe(revision)
      return update.revision
    },
  }
}

it("applies the edit in flight, then only the latest edit sent meanwhile", async () => {
  const { edits, revision, requests, texts, updates, accept } = open("start")
  const first = edits.edit("A", revision)
  void edits.edit("B", revision)
  void edits.edit("C", revision)

  accept()
  await first
  accept()

  expect(texts).toEqual(["A", "C"])
  expect(requests).toEqual([])
  expect(updates).toEqual([])
})

it("ignores an edit with an outdated revision", async () => {
  const { edits, revision, requests, write } = open("start")
  write("external")

  await edits.edit("outdated", revision)

  expect(requests).toEqual([])
})

it("sends an external change to an idle UI and accepts edits based on it", async () => {
  const { edits, texts, write, accept, invalidated } = open("start")
  write("external")

  const later = edits.edit("later", invalidated("external"))
  accept()
  await later

  expect(texts).toEqual(["external", "later"])
})

it("drops the queued edit when an external change overtakes the one in flight", async () => {
  const { edits, revision, requests, texts, write, accept, refuse, invalidated } = open("start")
  const first = edits.edit("A", revision)
  void edits.edit("B", revision)

  write("external")
  const current = invalidated("external")
  // VS Code refuses an edit computed for an earlier document version.
  refuse()
  await first
  expect(requests).toEqual([])

  const later = edits.edit("later", current)
  accept()
  await later
  expect(texts).toEqual(["external", "later"])
})

it.each([
  { outcome: "resolves false", error: undefined },
  { outcome: "rejects", error: new Error("The file is read-only.") },
])("restores the document's text and shows an error when applyEdit $outcome", async ({ error }) => {
  const { edits, revision, refuse, invalidated } = open("start")
  const sent = edits.edit("A", revision)

  refuse(error)
  await sent

  invalidated("start")
  expect(vscode.window.showErrorMessage).toHaveBeenCalledOnce()
})

it("applies LF text to a CRLF document as the UI's own change", async () => {
  const { edits, revision, texts, updates, accept } = open(
    '{\r\n  "ticks": 1\r\n}\r\n',
    vscode.EndOfLine.CRLF,
  )
  const sent = edits.edit('{\n  "ticks": 2,\n  "at": 0\n}\n', revision)

  accept()
  await sent

  expect(texts).toEqual(['{\r\n  "ticks": 2,\r\n  "at": 0\r\n}\r\n'])
  expect(updates).toEqual([])
})

it.each([
  { half: "high", before: "\uD83D\uDE00", after: "\uD83D\uDE01" },
  { half: "low", before: "\uD83D\uDE00", after: "\uD83E\uDE00" },
])("replaces whole emoji that share the $half surrogate", async ({ before, after }) => {
  const { edits, revision, texts, replaced, accept } = open(`{ "title": "${before}" }`)
  const sent = edits.edit(`{ "title": "${after}" }`, revision)

  accept()
  await sent

  expect(texts).toEqual([`{ "title": "${after}" }`])
  expect(replaced.map((text) => text.isWellFormed())).toEqual([true])
})

it("applies nothing to a closed document", async () => {
  const { edits, revision, requests, close } = open("start")
  close()

  await edits.edit("A", revision)

  expect(requests).toEqual([])
})

it("sends the queued text when the UI synchronizes", () => {
  const { edits, revision, updates } = open("start")
  void edits.edit("A", revision)
  void edits.edit("B", revision)

  edits.sync()

  expect(updates).toEqual([{ text: "B", revision }])
})

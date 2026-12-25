import { beforeEach, expect, test } from "vite-plus/test"

import type { GlossaryEditOperation } from "@/lib/glossary/export"
import { LocalGlossaryWork, addGlossaryTerm, pickGlossaryEntry } from "@/lib/glossary/local-work"
import type { GlossaryEntry } from "@/lib/glossary/manifest"
import { emptyGlossaryRow } from "@/lib/glossary/rows"

const KEY = "gtmc:glossary:edits:alice"

/** Storage shared by every tab of one browser. */
let stored: Map<string, string>

class Tab extends EventTarget {
  blocked = false
  full = false

  get localStorage() {
    if (this.blocked) throw new DOMException("Access is denied", "SecurityError")
    return {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (this.full) throw new DOMException("Storage is full", "QuotaExceededError")
        stored.set(key, value)
      },
      removeItem: (key: string) => void stored.delete(key),
    }
  }

  /** The browser delivers this after another tab writes. */
  receiveStorageEvent() {
    this.dispatchEvent(new Event("storage"))
  }

  warnsBeforeClosing() {
    return !this.dispatchEvent(new Event("beforeunload", { cancelable: true }))
  }
}

function term(name: string): GlossaryEditOperation {
  const after = { ...emptyGlossaryRow(), "Full Form (English)": name }
  return { kind: "add", slug: name.toLowerCase(), after }
}

function open(tab = new Tab(), userId = "alice") {
  const work = new LocalGlossaryWork(userId, tab)
  return {
    tab,
    work,
    add: (name: string) => work.update((operations) => [...operations, term(name)]),
    slugs: () => work.getSnapshot().operations.map(({ slug }) => slug),
    status: () => work.getSnapshot().status,
  }
}

beforeEach(() => {
  stored = new Map()
})

test("resumes a user's changes after a reload and keeps them from other users", () => {
  const before = open()
  before.add("Piston")

  const reloaded = open()
  expect(reloaded.work.getSnapshot()).toEqual({ operations: [term("Piston")], status: "saved" })
  expect(reloaded.tab.warnsBeforeClosing()).toBe(false)
  expect(open(new Tab(), "bob").slugs()).toEqual([])
})

test("follows edits from another tab, so later edits here build on them", () => {
  const first = open()
  const second = open()
  first.add("Piston")
  second.tab.receiveStorageEvent()
  second.add("Hopper")

  expect(second.status()).toBe("saved")
  expect(open().slugs()).toEqual(["piston", "hopper"])
})

test("stops saving instead of overwriting a change it was not told about", () => {
  const first = open()
  const second = open()
  first.add("Piston")
  second.add("Hopper")
  second.add("Observer")

  expect(second.status()).toBe("conflict")
  expect(second.slugs()).toEqual(["hopper", "observer"])
  expect(second.tab.warnsBeforeClosing()).toBe(true)
  expect(open().slugs()).toEqual(["piston"])

  second.work.discard()
  expect(second.slugs()).toEqual(["hopper", "observer"])
  expect(open().slugs()).toEqual(["piston"])
})

test("resolves a conflict only in the direction the user picks", () => {
  const first = open()
  const keeps = open()
  const loads = open()
  first.add("Piston")
  keeps.add("Hopper")
  loads.add("Observer")

  loads.work.loadSaved()
  expect(loads.work.getSnapshot()).toEqual({ operations: [term("Piston")], status: "saved" })
  expect(loads.tab.warnsBeforeClosing()).toBe(false)

  keeps.work.replaceSaved()
  expect(keeps.status()).toBe("saved")
  expect(open().slugs()).toEqual(["hopper"])
})

test("does not report a conflict when two tabs make the same change", () => {
  const first = open()
  const second = open()
  first.add("Piston")
  second.add("Piston")
  expect(second.status()).toBe("saved")
})

test("keeps this tab's changes when another tab discards the saved copy", () => {
  open().add("Piston")
  const first = open()
  const second = open()
  first.work.discard()
  expect(first.slugs()).toEqual([])
  expect(open().slugs()).toEqual([])

  second.tab.receiveStorageEvent()
  expect(second.status()).toBe("conflict")
  expect(second.slugs()).toEqual(["piston"])
})

test("catches up when a page returns from the back/forward cache", () => {
  const cached = open()
  open().add("Piston")
  cached.tab.dispatchEvent(new Event("pageshow"))
  expect(cached.slugs()).toEqual(["piston"])
})

test("keeps edits in memory while storage is full, then saves them all", () => {
  const { add, slugs, status, tab, work } = open()
  add("Piston")
  tab.full = true
  add("Hopper")

  expect(status()).toBe("failed")
  expect(slugs()).toEqual(["piston", "hopper"])
  expect(tab.warnsBeforeClosing()).toBe(true)
  expect(open().slugs()).toEqual(["piston"])

  tab.full = false
  work.retry()
  expect(status()).toBe("saved")
  expect(tab.warnsBeforeClosing()).toBe(false)
  expect(open().slugs()).toEqual(["piston", "hopper"])
})

test("does not replace unsaved edits when another tab saves", () => {
  const first = open()
  const second = open()
  first.tab.full = true
  first.add("Piston")
  second.add("Hopper")
  first.tab.receiveStorageEvent()

  expect(first.status()).toBe("conflict")
  expect(first.slugs()).toEqual(["piston"])
})

test("retrying a replacement that failed still replaces the saved copy", () => {
  const { add, status, tab, work } = open()
  open().add("Piston")
  add("Hopper")
  tab.full = true
  work.replaceSaved()
  expect(status()).toBe("failed")
  expect(open().slugs()).toEqual(["piston"])

  tab.full = false
  work.retry()
  expect(status()).toBe("saved")
  expect(open().slugs()).toEqual(["hopper"])
})

test("works without storage and does not overwrite a copy that appears later", () => {
  open().add("Piston")
  const tab = new Tab()
  tab.blocked = true
  const blocked = open(tab)
  expect(blocked.status()).toBe("failed")
  expect(tab.warnsBeforeClosing()).toBe(false)

  blocked.add("Hopper")
  expect(blocked.slugs()).toEqual(["hopper"])
  expect(tab.warnsBeforeClosing()).toBe(true)

  tab.blocked = false
  blocked.work.retry()
  expect(blocked.status()).toBe("conflict")
  expect(open().slugs()).toEqual(["piston"])
})

test.each(["{", '{"operations":[]}', '[{"kind":"edit","slug":"piston","after":{}}]'])(
  "leaves an unreadable saved copy alone until the user replaces it: %s",
  (raw) => {
    stored.set(KEY, raw)
    const { add, status, work } = open()
    add("Hopper")
    expect(status()).toBe("unreadable")
    expect(stored.get(KEY)).toBe(raw)

    work.replaceSaved()
    expect(status()).toBe("saved")
    expect(open().slugs()).toEqual(["hopper"])
  },
)

const index = { sortKey: "piston", letter: "P" }
const piston: GlossaryEntry = {
  slug: "piston",
  fullFormEn: "Piston",
  shortForm: "",
  categories: ["Blocks"],
  regex: "",
  description: "Pushes blocks",
  related: "",
  isControversial: false,
  translations: {},
  indexByLocale: { en: index, zh: index },
}
const entries = new Map([[piston.slug, piston]])

test("picking a term again keeps its edit or deletion", () => {
  const [picked] = pickGlossaryEntry([], piston, entries)
  if (!picked.after) throw new Error("Expected an editable row")
  const edited = [{ ...picked, after: { ...picked.after, Description: "Pushes 12 blocks" } }]
  expect(pickGlossaryEntry(edited, piston, entries)).toBe(edited)

  const deleted: GlossaryEditOperation[] = [
    { kind: "delete", slug: "piston", before: picked.before },
  ]
  expect(pickGlossaryEntry(deleted, piston, entries)).toBe(deleted)
})

test("picking an untouched term again loads its current glossary row", () => {
  const stale = pickGlossaryEntry([], { ...piston, description: "Old text" }, entries)
  const [operation, ...rest] = pickGlossaryEntry(stale, piston, entries)
  expect(rest).toEqual([])
  expect(operation.before?.Description).toBe("Pushes blocks")
})

test("picks a published term even when a resumed new term has the same slug", () => {
  const operations = pickGlossaryEntry([term("Piston")], piston, entries)
  expect(operations.map(({ kind, slug }) => [kind, slug])).toEqual([
    ["add", "piston-2"],
    ["edit", "piston"],
  ])
})

test("gives new terms slugs that neither the glossary nor other changes use", () => {
  const once = addGlossaryTerm([], " Piston ", entries)
  const twice = addGlossaryTerm(once, "Piston", entries)
  expect(twice.map(({ slug }) => slug)).toEqual(["piston-2", "piston-3"])
  expect(twice[0].after?.["Full Form (English)"]).toBe("Piston")
})

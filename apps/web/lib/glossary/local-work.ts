import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"
import type { GlossaryEditOperation } from "@/lib/glossary/export"
import type { GlossaryEntry } from "@/lib/glossary/manifest"
import { glossaryOperationsSchema } from "@/lib/glossary/operations"
import { emptyGlossaryRow, glossaryEntryToRow } from "@/lib/glossary/rows"
import { generateUniqueSlug } from "@/lib/glossary/slug"

type Operations = readonly GlossaryEditOperation[]
type Entries = ReadonlyMap<string, GlossaryEntry>

/**
 * - `saved`: the browser holds these operations.
 * - `failed`: the browser refused to read or write. The operations exist only in memory.
 * - `conflict`: another tab changed or discarded the saved copy. Saving is paused.
 * - `unreadable`: the saved copy is not a valid set of operations. Saving is paused.
 */
export type LocalWorkStatus = "saved" | "failed" | "conflict" | "unreadable"

export interface LocalWorkSnapshot {
  operations: Operations
  status: LocalWorkStatus
}

interface BrowserTab extends EventTarget {
  /** Browsers that block site data throw when this is read. */
  readonly localStorage: Pick<Storage, "getItem" | "setItem" | "removeItem">
}

export function hasGlossaryChange({ kind, before, after }: GlossaryEditOperation) {
  return kind !== "edit" || GLOSSARY_COLUMNS.some((column) => before?.[column] !== after?.[column])
}

function unusedSlug(name: string, operations: Operations, entries: Entries) {
  const used = new Set(entries.keys())
  for (const operation of operations) used.add(operation.slug)
  return generateUniqueSlug(name, used)
}

export function addGlossaryTerm(
  operations: Operations,
  query: string,
  entries: Entries,
): Operations {
  const name = query.trim()
  const after = emptyGlossaryRow()
  after["Full Form (English)"] = name
  const slug = unusedSlug(name || "new-term", operations, entries)
  return [...operations, { kind: "add", slug, after }]
}

export function pickGlossaryEntry(
  operations: Operations,
  entry: GlossaryEntry,
  entries: Entries,
): Operations {
  const existing = operations.find(({ slug }) => slug === entry.slug)
  if (existing && existing.kind !== "add" && hasGlossaryChange(existing)) return operations

  const row = glossaryEntryToRow(entry)
  const picked: GlossaryEditOperation = { kind: "edit", slug: entry.slug, before: row, after: row }
  if (!existing) return [...operations, picked]
  if (existing.kind === "add") {
    // The glossary gained a term with this slug after the user added their own.
    const slug = unusedSlug(existing.slug, operations, entries)
    return [...operations.map((op) => (op === existing ? { ...op, slug } : op)), picked]
  }
  // Nothing was edited, so replace a row that may predate the current glossary.
  return operations.map((op) => (op === existing ? picked : op))
}

function parseOperations(raw: string): Operations | null {
  try {
    return glossaryOperationsSchema.parse(JSON.parse(raw))
  } catch {
    return null
  }
}

/** One user's glossary changes, written to browser storage as soon as they are made. */
export class LocalGlossaryWork {
  readonly #tab: BrowserTab
  readonly #key: string
  readonly #listeners = new Set<() => void>()
  /** The stored text this tab last read or wrote. Anything else came from another tab. */
  #base: string | null = null
  #snapshot: LocalWorkSnapshot = { operations: [], status: "saved" }

  constructor(userId: string, tab: BrowserTab) {
    this.#tab = tab
    this.#key = `gtmc:glossary:edits:${userId}`
    this.loadSaved()
    tab.addEventListener("storage", this.#sync)
    // A page restored from the back/forward cache missed the storage events.
    tab.addEventListener("pageshow", this.#sync)
  }

  getSnapshot = () => this.#snapshot

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  update(change: (operations: Operations) => Operations) {
    const { operations, status } = this.#snapshot
    const next = change(operations)
    if (next === operations) return
    if (status === "conflict" || status === "unreadable") this.#publish(next, status)
    else this.#write(next)
  }

  retry() {
    if (this.#snapshot.status === "failed") this.#write(this.#snapshot.operations)
  }

  /** Overwrites whatever is stored with the operations in this tab. */
  replaceSaved() {
    this.#write(this.#snapshot.operations, true)
  }

  /** Drops the operations in this tab and takes whatever is stored. */
  loadSaved() {
    try {
      this.#adopt(this.#tab.localStorage.getItem(this.#key))
    } catch {
      this.#publish(this.#snapshot.operations, "failed")
    }
  }

  /** Deletes the operations, unless another tab has changed the stored copy. */
  discard() {
    try {
      const storage = this.#tab.localStorage
      if (storage.getItem(this.#key) !== this.#base) {
        this.#publish(this.#snapshot.operations, "conflict")
        return
      }
      storage.removeItem(this.#key)
      this.#base = null
      this.#publish([], "saved")
    } catch {
      this.#publish([], "failed")
    }
  }

  #write(operations: Operations, overwrite = false) {
    const raw = JSON.stringify(operations)
    try {
      const storage = this.#tab.localStorage
      const current = storage.getItem(this.#key)
      // Accept the stored copy even if writing fails, so that a retry replaces it too.
      if (overwrite) this.#base = current
      if (current !== raw) {
        if (current !== this.#base) {
          this.#publish(operations, "conflict")
          return
        }
        storage.setItem(this.#key, raw)
      }
      this.#base = raw
      this.#publish(operations, "saved")
    } catch {
      this.#publish(operations, "failed")
    }
  }

  #sync = () => {
    const { operations, status } = this.#snapshot
    if (status === "conflict") return
    let raw: string | null
    try {
      raw = this.#tab.localStorage.getItem(this.#key)
    } catch {
      // The next write reports that storage is unavailable.
      return
    }
    if (raw === this.#base) return
    // Follow edits from other tabs, but never let a deletion there empty this one.
    if (operations.length && (status !== "saved" || raw === null)) {
      this.#publish(operations, "conflict")
    } else {
      this.#adopt(raw)
    }
  }

  #adopt(raw: string | null) {
    this.#base = raw
    const operations = raw === null ? [] : parseOperations(raw)
    if (operations) this.#publish(operations, "saved")
    else this.#publish(this.#snapshot.operations, "unreadable")
  }

  #publish(operations: Operations, status: LocalWorkStatus) {
    this.#snapshot = { operations, status }
    // In-memory operations survive navigation within the site, so warn on every page.
    if (status !== "saved" && operations.some(hasGlossaryChange)) {
      this.#tab.addEventListener("beforeunload", this.#warn)
    } else {
      this.#tab.removeEventListener("beforeunload", this.#warn)
    }
    for (const listener of this.#listeners) listener()
  }

  #warn = (event: Event) => event.preventDefault()
}

const workByUser = new Map<string, LocalGlossaryWork>()

/** Browser only. Returns the same instance for the life of the page. */
export function localWorkFor(userId: string): LocalGlossaryWork {
  let work = workByUser.get(userId)
  if (!work) {
    work = new LocalGlossaryWork(userId, window)
    workByUser.set(userId, work)
  }
  return work
}

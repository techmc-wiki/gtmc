import type { Config } from "@gtmc/microtiming/edit"
import { isRecord, type Pos } from "@gtmc/microtiming/wire"
import { useState } from "react"

import { type ClickableBlock, entryChanged, readBot } from "@/lib/microtiming/editor-config"

type EntryPanel = "actions" | "bots"
/** A form for an entry that the file does not have yet. */
type NewForm = { panel: "actions"; block: ClickableBlock } | { panel: "bots" }
export type OpenForm =
  | { panel: "actions"; id?: undefined; block: ClickableBlock }
  | { panel: "bots"; id?: undefined; places: Pos[] }
  | { panel: "actions"; id: string; entry: unknown }
  | { panel: "bots"; id: string; entry: unknown; places: Pos[] }

export interface Forms {
  form: OpenForm | null
  /** The entry whose form closed because undo or redo changed it. */
  closed?: { panel: EntryPanel; id: string }
  open: (form: NewForm) => void
  edit: (panel: EntryPanel, id: string) => void
  /** Replaces the places in the open bot form. */
  setPlaces: (places: Pos[]) => void
  close: () => void
}

/** Stands in for a file that cannot be read. */
const NO_CONFIG: Config = {}

/** Whether a new bot's form still has places while the file cannot be read. */
function hasStalePlaces(file: Config | null, form: OpenForm | null): boolean {
  if (file !== null || form?.panel !== "bots") return false
  return form.id === undefined && form.places.length > 0
}

/** The one open form of an action or a bot. The page holds it, so that the picture can open it. */
export function useForms(file: Config | null): Forms {
  const config = file ?? NO_CONFIG
  const [form, setForm] = useState<OpenForm | null>(null)
  const [closed, setClosed] = useState<Forms["closed"]>()
  if (form?.id !== undefined && entryChanged(config, form.panel, form.id, form.entry)) {
    setForm(null)
    setClosed({ panel: form.panel, id: form.id })
  }
  // The bot form unmounts with the panels and starts over, so its places must too.
  if (hasStalePlaces(file, form)) setForm({ panel: "bots", places: [] })
  function show(next: OpenForm) {
    setForm(next)
    setClosed(undefined)
  }
  return {
    form,
    closed,
    open: (next) => show(next.panel === "bots" ? { ...next, places: [] } : next),
    edit: (panel, id) => {
      const entries = config[panel]
      if (!isRecord(entries)) return
      const entry = entries[id]
      if (panel === "actions") show({ panel, id, entry })
      else show({ panel, id, entry, places: isRecord(entry) ? readBot(entry).fields.at : [] })
    },
    setPlaces: (places) =>
      setForm((current) => (current?.panel === "bots" ? { ...current, places } : current)),
    close: () => setForm(null),
  }
}

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { useState } from "react"

import { type ClickableBlock, entryChanged } from "@/lib/microtiming/editor-config"

type EntryPanel = "actions" | "bots"
export type OpenForm =
  | { panel: "actions"; id?: undefined; block: ClickableBlock }
  | { panel: "bots"; id?: undefined }
  | { panel: EntryPanel; id: string; entry: unknown }

export interface Forms {
  form: OpenForm | null
  /** The entry whose form closed because undo or redo changed it. */
  closed?: { panel: EntryPanel; id: string }
  open: (form: OpenForm) => void
  edit: (panel: EntryPanel, id: string) => void
  close: () => void
}

/** The one open form of an action or a bot. The page holds it, so that the picture can open it. */
export function useForms(config: Config): Forms {
  const [form, setForm] = useState<OpenForm | null>(null)
  const [closed, setClosed] = useState<Forms["closed"]>()
  if (form?.id !== undefined && entryChanged(config, form.panel, form.id, form.entry)) {
    setForm(null)
    setClosed({ panel: form.panel, id: form.id })
  }
  function open(next: OpenForm) {
    setForm(next)
    setClosed(undefined)
  }
  return {
    form,
    closed,
    open,
    edit: (panel, id) => {
      const entries = config[panel]
      if (isRecord(entries)) open({ panel, id, entry: entries[id] })
    },
    close: () => setForm(null),
  }
}

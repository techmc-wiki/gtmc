import type { Pos } from "@gtmc/microtiming/wire"
import { useCallback, useState } from "react"

import type { StagePick } from "@/components/microtiming/editor-stage"
import type { OpenForm } from "@/components/microtiming/editor/use-forms"
import type { PickInPicture, PickMode } from "@/components/microtiming/editor/use-pick"
import type { Panel } from "@/lib/microtiming/editor-config"

/** Sends a hit in the picture to the form that asked for it, or else selects the block. */
export function useStagePick({
  openForm,
  onSelect,
  onReturn,
}: {
  openForm: OpenForm | null
  onSelect: (at: Pos) => void
  /** Brings back the panel of the form that took a hit. */
  onReturn: (panel: Panel) => void
}) {
  /** The form that takes the hits in the picture. */
  const [picker, setPicker] = useState<{ mode: PickMode; done: (hit: StagePick) => void }>()
  const pickInPicture = useCallback<PickInPicture>((mode, done) => {
    const next = { mode, done }
    setPicker(next)
    return () => setPicker((current) => (current === next ? undefined : current))
  }, [])

  function onPick(hit: StagePick) {
    if (picker?.mode !== "block") onSelect(hit.at)
    if (!picker) return
    picker.done(hit)
    if (openForm) onReturn(openForm.panel)
  }

  return { mode: picker?.mode ?? "action", onPick, pickInPicture }
}

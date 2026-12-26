import { useEffect, useEffectEvent } from "react"

import { historyKey } from "@/lib/microtiming/editor-page"
import type { PlaygroundSession } from "@/lib/microtiming/playground"

/** Undo and redo from the keyboard, outside text fields and dialogs. */
export function useHistoryKeys(session: PlaygroundSession, disabled: boolean) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const step = historyKey(event)
    if (!step || disabled || event.defaultPrevented) return
    const { target } = event
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable], [data-slot="dialog-content"]')
    ) {
      return
    }
    event.preventDefault()
    session[step]()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listen)
    return () => window.removeEventListener("keydown", listen)
  }, [])
}

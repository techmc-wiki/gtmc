import { type RefObject, useState } from "react"

import type { PlaygroundDocument, PlaygroundSession } from "@/lib/microtiming/playground"

/** Whether the reader is in the middle of something that leaving the editor would interrupt. */
function isTyping(root: HTMLElement | null) {
  const active = document.activeElement
  return (
    (root?.contains(active) && active?.matches("input, textarea")) ||
    root?.querySelector("[data-unapplied]") != null ||
    document.querySelector('[data-slot="dialog-content"]') !== null
  )
}

/** Which result is on screen, which one waits to be looked at, and the run that makes one. */
export function useResultView({
  session,
  file,
  root,
  onRun,
}: {
  session: PlaygroundSession
  file: PlaygroundDocument
  /** The editor on the page. */
  root: RefObject<HTMLElement | null>
  onRun: () => void
}) {
  /** The result on screen. Null while editing. */
  const [playing, setPlaying] = useState<string | null>(null)
  /** A result that arrived while a form was open. */
  const [offered, setOffered] = useState<string | null>(null)

  const { result } = file
  const shown = result && result.key === playing ? result : null
  /** The key of the offered result while it can be shown. */
  const ready = !shown && result && offered === result.key ? result.key : null

  function show(key: string | null) {
    setPlaying(key)
    setOffered(null)
  }
  function toggle() {
    show(shown ? null : (result?.key ?? null))
  }
  async function run() {
    onRun()
    await session.run()
    const { document: next } = session.getSnapshot()
    if (next?.key !== file.key || !next.result || next.result.key === result?.key) return
    const { key } = next.result
    const typing = isTyping(root.current)
    setPlaying((current) => (current === null && typing ? null : key))
    setOffered(key)
  }

  return { shown, ready, show, toggle, run }
}

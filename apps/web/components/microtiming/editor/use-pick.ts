import { useEffect, useEffectEvent } from "react"

import type { EditorStageProps, StagePick } from "@/components/microtiming/editor-stage"

export type PickMode = EditorStageProps["pick"]
/** Sends every hit in the picture to `done` until the answer is called. Keeps its identity. */
export type PickInPicture = (mode: PickMode, done: (hit: StagePick) => void) => () => void

/** Takes hits from the picture while `mode` is set. Escape stops it. */
export function usePick(
  pickInPicture: PickInPicture,
  mode: PickMode | null,
  onHit: (hit: StagePick) => void,
  onStop: () => void,
) {
  const hit = useEffectEvent(onHit)
  const stop = useEffectEvent(onStop)
  useEffect(() => {
    if (!mode) return
    const release = pickInPicture(mode, (found) => hit(found))
    const listen = ({ key }: KeyboardEvent) => {
      if (key === "Escape") stop()
    }
    window.addEventListener("keydown", listen)
    return () => {
      release()
      window.removeEventListener("keydown", listen)
    }
  }, [mode, pickInPicture])
}

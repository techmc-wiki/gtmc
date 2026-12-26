import { type RefObject, useEffect, useState } from "react"

import type { Panel } from "@/lib/microtiming/editor-config"

/** Answers a call that moves the focus to the failing field of a panel, or to the panel. */
export function useFocusGoal(root: RefObject<HTMLElement | null>) {
  /** The panel whose failing field takes the focus. A new object each time. */
  const [goal, setGoal] = useState<{ panel: Panel }>()

  useEffect(() => {
    if (!goal) return
    // The tab shows its panel after this commit.
    const frame = requestAnimationFrame(() => {
      const panel = root.current?.querySelector<HTMLElement>(`[data-panel="${goal.panel}"]`)
      const field = panel?.querySelector<HTMLElement>(
        '[aria-invalid="true"], [data-failing] [data-edit]',
      )
      ;(field ?? panel)?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [goal, root])

  return (panel: Panel) => setGoal({ panel })
}

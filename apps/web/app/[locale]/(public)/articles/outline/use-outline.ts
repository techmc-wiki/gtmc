"use client"

import type { ArticleOutlineEntry } from "@gtmc/preprocess/markdown/article-outline"
import { useEffect, useState, type RefObject } from "react"

import type { ProximitySection } from "@/components/ui/shadcn/proximity-sidebar"

export type OutlineItem = ProximitySection
const EMPTY_OUTLINE: OutlineItem[] = []

/** Maps the article's server-built headings to the rendered elements they scroll to. */
export function useOutline(
  root: RefObject<HTMLElement | null>,
  entries: ArticleOutlineEntry[],
): OutlineItem[] {
  const [resolved, setResolved] = useState(() => ({ entries, outline: EMPTY_OUTLINE }))

  useEffect(() => {
    const container = root.current
    if (!container) return
    let frame = 0

    const scan = () => {
      frame = 0
      // Next.js keeps previous pages mounted inside hidden Activity boundaries.
      const article = [...container.querySelectorAll<HTMLElement>("[data-article-content]")].find(
        (element) => element.checkVisibility(),
      )
      const headings = new Map<string, HTMLElement>()
      article
        ?.querySelectorAll<HTMLElement>("h1[id], h2[id], h3[id], h4[id]")
        .forEach((element) => {
          if (!headings.has(element.id)) headings.set(element.id, element)
        })

      const next = entries.flatMap((entry) => {
        const element = headings.get(entry.id)
        return element ? [{ ...entry, element }] : []
      })

      setResolved((previous) =>
        previous.entries === entries &&
        previous.outline.length === next.length &&
        previous.outline.every(
          (item, index) =>
            item.id === next[index].id &&
            item.element === next[index].element &&
            item.label === next[index].label &&
            item.level === next[index].level &&
            item.advanced === next[index].advanced,
        )
          ? previous
          : { entries, outline: next.length ? next : EMPTY_OUTLINE },
      )
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(scan)
    }
    schedule()
    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [entries, root])

  return resolved.entries === entries ? resolved.outline : EMPTY_OUTLINE
}

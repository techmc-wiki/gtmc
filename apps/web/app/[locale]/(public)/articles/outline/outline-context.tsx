"use client"

import type { ArticleOutlineEntry } from "@gtmc/preprocess/markdown/article-outline"
import * as React from "react"

import { usePathname } from "@/i18n/navigation"

interface ArticleOutlineState {
  pathname: string
  entries: ArticleOutlineEntry[]
}

interface ArticleOutlineStore {
  state: ArticleOutlineState | null
  set: (pathname: string, entries: ArticleOutlineEntry[]) => void
}

const EMPTY_ENTRIES: ArticleOutlineEntry[] = []
const ArticleOutlineContext = React.createContext<ArticleOutlineStore | null>(null)

function useArticleOutlineStore(): ArticleOutlineStore {
  const store = React.useContext(ArticleOutlineContext)
  if (!store) {
    throw new Error("Article outline components must be used inside ArticleOutlineProvider")
  }
  return store
}

export function ArticleOutlineProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<ArticleOutlineState | null>(null)

  const set = React.useCallback((pathname: string, entries: ArticleOutlineEntry[]) => {
    setState((previous) =>
      previous && previous.pathname === pathname && previous.entries === entries
        ? previous
        : { pathname, entries },
    )
  }, [])

  const store = React.useMemo(() => ({ state, set }), [state, set])

  return <ArticleOutlineContext.Provider value={store}>{children}</ArticleOutlineContext.Provider>
}

/** Publishes the article's server-built outline to the reader layout. */
export function ArticleOutlineSource({ entries }: { entries: ArticleOutlineEntry[] }) {
  const pathname = usePathname()
  const store = useArticleOutlineStore()

  React.useEffect(() => {
    store.set(pathname, entries)
  }, [entries, pathname, store])

  return null
}

export function useArticleOutlineEntries(): ArticleOutlineEntry[] {
  const store = useArticleOutlineStore()
  const pathname = usePathname()

  return store.state?.pathname === pathname ? store.state.entries : EMPTY_ENTRIES
}

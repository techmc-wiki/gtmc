"use client"

import { useSyncExternalStore } from "react"

const DIRECT_EDIT_KEY = "gtmc_direct_edit"

const listeners = new Set<() => void>()

// Holds the choice for this page only when the browser refuses storage access.
let unsavedChoice: boolean | undefined

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === DIRECT_EDIT_KEY || event.key === null) onStoreChange()
  }
  listeners.add(onStoreChange)
  window.addEventListener("storage", handleStorage)
  return () => {
    listeners.delete(onStoreChange)
    window.removeEventListener("storage", handleStorage)
  }
}

function getSnapshot(): boolean {
  if (unsavedChoice !== undefined) return unsavedChoice
  try {
    return window.localStorage.getItem(DIRECT_EDIT_KEY) === "true"
  } catch {
    return false
  }
}

const getServerSnapshot = () => false

function setDirectEdit(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(DIRECT_EDIT_KEY, "true")
    else window.localStorage.removeItem(DIRECT_EDIT_KEY)
    unsavedChoice = undefined
  } catch {
    unsavedChoice = enabled
  }
  for (const listener of listeners) listener()
}

/** Whether article edit buttons skip the introduction and open github.dev. */
export function useDirectEditPreference() {
  const directEdit = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return [directEdit, setDirectEdit] as const
}

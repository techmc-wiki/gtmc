"use client"

import { useSyncExternalStore } from "react"

import { getRedstoneDisplay, subscribeRedstoneDisplay } from "./store"

/** The overlay ZIP every viewer should draw with now, or `null` for vanilla textures. */
export function useRedstoneDisplayPack(): Uint8Array | null {
  return useSyncExternalStore(
    subscribeRedstoneDisplay,
    () => getRedstoneDisplay().pack,
    () => null,
  )
}

export function useRedstoneDisplayStatus() {
  return useSyncExternalStore(
    subscribeRedstoneDisplay,
    () => getRedstoneDisplay().status,
    () => "off" as const,
  )
}

/**
 * XK Redstone Display by XeKr, drawn over the vanilla textures in every schematic viewer.
 *
 * CC BY-NC-ND 4.0: the site serves the author's ZIP unmodified and combines it with the vanilla
 * textures only in the reader's browser. Never publish a repacked or merged copy.
 */
const PACK_URL = "/xk-redstone-display.zip"
const STORAGE_KEY = "redstone-display"
/** Viewers draw vanilla textures after this and change when the pack arrives. */
const RESTORE_WAIT_MS = 3000

interface RedstoneDisplayState {
  status: "off" | "loading" | "on"
  /** The pack's ZIP while the display is on. `null` draws vanilla textures. */
  pack: Uint8Array | null
}

const OFF: RedstoneDisplayState = { status: "off", pack: null }
const LOADING: RedstoneDisplayState = { status: "loading", pack: null }

let state = OFF
let download: Promise<Uint8Array> | null = null
let restored: Promise<void> | null = null
let followsOtherTabs = false
/** Downloaded share in `[0, 1]`, or `null` while the size is unknown. */
let progress: number | null = null
const listeners = new Set<() => void>()
const progressListeners = new Set<(progress: number | null) => void>()

function setState(next: RedstoneDisplayState) {
  if (state === next) return
  state = next
  for (const listener of listeners) listener()
}

function setProgress(next: number | null) {
  progress = next
  for (const listener of progressListeners) listener(next)
}

function reportFailure(error: unknown) {
  console.error("Redstone display textures:", error)
}

/** The display is on until the reader turns it off. */
function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off"
  } catch {
    return true
  }
}

function writePreference(enabled: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off")
  } catch {
    // Without storage the choice lasts until the page unloads.
  }
}

async function fetchPack(): Promise<Uint8Array> {
  setProgress(null)
  const response = await fetch(PACK_URL)
  if (!response.ok || !response.body) throw new Error(`${PACK_URL}: HTTP ${response.status}`)
  const total = Number(response.headers.get("content-length"))
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    chunks.push(read.value)
    size += read.value.byteLength
    if (total > 0) setProgress(Math.min(1, size / total))
  }
  const pack = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    pack.set(chunk, offset)
    offset += chunk.byteLength
  }
  return pack
}

function loadPack(): Promise<Uint8Array> {
  if (!download) {
    const started = fetchPack()
    download = started
    started.catch(() => {
      if (download === started) download = null
    })
  }
  return download
}

/** Starts the download early, when the reader is about to turn the display on. */
export function prefetchRedstoneDisplay(): void {
  loadPack().catch(() => {
    // Turning the display on downloads again and reports the failure.
  })
}

/**
 * Rejects when the pack cannot be downloaded, which leaves the display off. A failure after the
 * reader turned it off again does not matter to them, so that one resolves.
 */
async function enable(): Promise<void> {
  if (state.status !== "off") return
  setState(LOADING)
  try {
    const pack = await loadPack()
    // The reader may have turned it off again meanwhile.
    if (state === LOADING) setState({ status: "on", pack })
  } catch (error) {
    if (state !== LOADING) return
    setState(OFF)
    throw error
  }
}

/**
 * Turns the display on or off for every viewer and remembers the choice. A failed download leaves
 * the earlier choice.
 */
export async function setRedstoneDisplay(enabled: boolean): Promise<void> {
  if (!enabled) {
    writePreference(false)
    setState(OFF)
    return
  }
  await enable()
  if (state.status === "on") writePreference(true)
}

/** Resolves once the pack arrived, failed or was turned off, or took too long to wait for. */
function waitWhileLoading(): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      listeners.delete(check)
      resolve()
    }
    const check = () => {
      if (state !== LOADING) finish()
    }
    const timer = setTimeout(finish, RESTORE_WAIT_MS)
    listeners.add(check)
    check()
  })
}

/**
 * Turns the display on unless the reader turned it off before, once per page. Resolves to the pack
 * to draw with, or `null` for vanilla textures, so that a viewer can wait for it instead of drawing
 * twice.
 */
export function restoreRedstoneDisplay(): Promise<Uint8Array | null> {
  if (!restored) {
    if (readPreference()) enable().catch(reportFailure)
    restored = waitWhileLoading()
  }
  // Later viewers follow whatever the reader has chosen since.
  return restored.then(() => state.pack)
}

function onStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return
  if (readPreference()) enable().catch(reportFailure)
  else setState(OFF)
}

export function subscribeRedstoneDisplay(listener: () => void): () => void {
  if (!followsOtherTabs) {
    // Kept for good: the next page may have viewers again.
    followsOtherTabs = true
    window.addEventListener("storage", onStorage)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const getRedstoneDisplay = (): RedstoneDisplayState => state

/** Reports the current progress at once, then every change. */
export function subscribeDownloadProgress(listener: (progress: number | null) => void): () => void {
  progressListeners.add(listener)
  listener(progress)
  return () => {
    progressListeners.delete(listener)
  }
}

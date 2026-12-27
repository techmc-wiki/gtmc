import { afterAll, beforeEach, expect, it, vi } from "vite-plus/test"

const storage = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
})
const fetchMock = vi.fn<typeof fetch>()
vi.stubGlobal("fetch", fetchMock)

const zip = new Uint8Array([1, 2, 3, 4])

/** Loads the module as a new page would. Pages share the storage. */
async function openPage() {
  vi.resetModules()
  return import("./store")
}

function online() {
  fetchMock.mockImplementation(
    async () => new Response(zip, { headers: { "content-length": "4" } }),
  )
}

beforeEach(() => {
  storage.clear()
  fetchMock.mockReset()
  online()
})

afterAll(() => {
  vi.unstubAllGlobals()
})

it("is on for a reader who never chose", async () => {
  const page = await openPage()

  expect(await page.restoreRedstoneDisplay()).toEqual(zip)
  expect(page.getRedstoneDisplay().status).toBe("on")
})

it("downloads nothing for a reader who turned it off", async () => {
  await (await openPage()).setRedstoneDisplay(false)

  const page = await openPage()
  expect(await page.restoreRedstoneDisplay()).toBeNull()
  expect(fetchMock).not.toHaveBeenCalled()
})

it("applies the choice on the next page", async () => {
  await (await openPage()).setRedstoneDisplay(true)

  const page = await openPage()
  expect(await page.restoreRedstoneDisplay()).toEqual(zip)
  expect(page.getRedstoneDisplay().status).toBe("on")

  await page.setRedstoneDisplay(false)
  expect(await page.restoreRedstoneDisplay()).toBeNull()
  expect(await (await openPage()).restoreRedstoneDisplay()).toBeNull()
})

it("does not remember a choice whose download failed, and tries again when asked", async () => {
  await (await openPage()).setRedstoneDisplay(false)
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
  const page = await openPage()

  await expect(page.setRedstoneDisplay(true)).rejects.toThrow("Failed to fetch")
  expect(page.getRedstoneDisplay().status).toBe("off")
  expect(await (await openPage()).restoreRedstoneDisplay()).toBeNull()

  await page.setRedstoneDisplay(true)
  expect(page.getRedstoneDisplay().pack).toEqual(zip)
})

it("falls back to vanilla on a page that is offline, and returns on the next", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {})
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))

  expect(await (await openPage()).restoreRedstoneDisplay()).toBeNull()
  expect(await (await openPage()).restoreRedstoneDisplay()).toEqual(zip)
})

it("stays off when the reader changes their mind during the download", async () => {
  const page = await openPage()

  const turningOn = page.setRedstoneDisplay(true)
  expect(page.getRedstoneDisplay().status).toBe("loading")
  await page.setRedstoneDisplay(false)
  await turningOn

  expect(page.getRedstoneDisplay()).toEqual({ status: "off", pack: null })
  expect(await (await openPage()).restoreRedstoneDisplay()).toBeNull()
})

it("reports nothing when a download fails after the reader turned it off", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
  const page = await openPage()

  const turningOn = page.setRedstoneDisplay(true)
  await page.setRedstoneDisplay(false)

  await expect(turningOn).resolves.toBeUndefined()
})

it("lets waiting viewers draw once the reader turns off a slow pack", async () => {
  fetchMock.mockReturnValue(new Promise(() => {}))
  const page = await openPage()

  const waiting = page.restoreRedstoneDisplay()
  await page.setRedstoneDisplay(false)

  expect(await waiting).toBeNull()
})

it("lets viewers start in vanilla when the remembered pack is slow", async () => {
  vi.useFakeTimers()
  try {
    const { promise, resolve } = Promise.withResolvers<Response>()
    fetchMock.mockReturnValue(promise)
    const page = await openPage()

    const waiting = page.restoreRedstoneDisplay()
    await vi.advanceTimersByTimeAsync(5000)
    expect(await waiting).toBeNull()

    resolve(new Response(zip))
    await vi.waitFor(() => expect(page.getRedstoneDisplay().pack).toEqual(zip))
  } finally {
    vi.useRealTimers()
  }
})

it("shares a prefetched download and reports its progress", async () => {
  const page = await openPage()
  page.prefetchRedstoneDisplay()
  const seen: (number | null)[] = []
  page.subscribeDownloadProgress((progress) => seen.push(progress))
  await page.setRedstoneDisplay(true)

  expect(fetchMock).toHaveBeenCalledOnce()
  expect(seen.at(-1)).toBe(1)
})

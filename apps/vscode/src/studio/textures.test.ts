import { afterAll, beforeEach, expect, it, vi } from "vite-plus/test"
import * as vscode from "vscode"

import { TexturePacks } from "./textures"

const host = vi.hoisted(() => ({
  vanillaTextures: true,
  redstoneDisplay: false,
  resourcePacks: [] as string[],
  readOnly: false,
  files: new Map<string, Uint8Array>(),
}))

// Only the extension host provides this module. The installed package has types alone.
vi.mock("vscode", () => ({
  Uri: {
    file: (path: string) => ({ path }),
    joinPath: ({ path }: { path: string }, name: string) => ({ path: `${path}/${name}` }),
  },
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replaceAll(/\{(\d+)\}/g, (_, index) => String(args[Number(index)])),
  },
  workspace: {
    getConfiguration: () => ({
      get: (key: "vanillaTextures" | "redstoneDisplay" | "resourcePacks") => host[key],
    }),
    getWorkspaceFolder: () => ({ uri: { path: "/articles" } }),
    fs: {
      stat: async ({ path }: { path: string }) => ({ size: host.files.get(path)?.byteLength ?? 0 }),
      createDirectory: async () => {},
      async readFile({ path }: { path: string }) {
        const file = host.files.get(path)
        if (!file) throw new Error("File not found")
        return file
      },
      async writeFile({ path }: { path: string }, content: Uint8Array) {
        if (host.readOnly) throw new Error("Read-only file system")
        host.files.set(path, content)
      },
    },
  },
}))

const fetchMock = vi.fn<typeof fetch>()
vi.stubGlobal("fetch", fetchMock)

const schematic = vscode.Uri.file("/lever.litematic")
const pack = new Uint8Array([1, 2, 3])
const newerPack = new Uint8Array([4, 5])

/** Loads as a new session would. Sessions share the storage. */
function openSession() {
  return new TexturePacks(vscode.Uri.file("/storage"))
}

function online(content = pack) {
  fetchMock.mockImplementation(async () => new Response(content))
}

function offline() {
  fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
}

beforeEach(() => {
  vi.resetAllMocks()
  host.vanillaTextures = true
  host.redstoneDisplay = false
  host.resourcePacks = []
  host.readOnly = false
  host.files.clear()
})

afterAll(() => {
  vi.unstubAllGlobals()
})

it("shares one download between panels", async () => {
  online()
  const textures = openSession()

  const loaded = await Promise.all([textures.load(schematic), textures.load(schematic)])
  const later = await textures.load(schematic)

  expect([...loaded, later]).toEqual([{ packs: [pack] }, { packs: [pack] }, { packs: [pack] }])
  expect(fetchMock).toHaveBeenCalledOnce()
})

it("makes no request when the setting is off", async () => {
  online()
  host.vanillaTextures = false

  expect(await openSession().load(schematic)).toEqual({ packs: [] })
  expect(fetchMock).not.toHaveBeenCalled()
})

it("stops an oversized download that has no Content-Length", async () => {
  const chunk = new Uint8Array(1024 * 1024)
  const cancel = vi.fn()
  let sent = 0
  const body = new ReadableStream({
    pull(controller) {
      if (sent++ < 70) controller.enqueue(chunk)
      else controller.close()
    },
    cancel,
  })
  fetchMock.mockResolvedValue(new Response(body))

  expect(await openSession().load(schematic)).toEqual({ packs: [], error: expect.any(String) })
  expect(cancel).toHaveBeenCalledOnce()
})

it("uses the stored copy while offline, then the network again", async () => {
  online()
  await openSession().load(schematic)

  offline()
  const textures = openSession()
  expect(await textures.load(schematic)).toEqual({ packs: [pack] })

  online(newerPack)
  expect(await textures.load(schematic)).toEqual({ packs: [newerPack] })
})

it("uses the stored copy when the server responds with an error", async () => {
  online()
  await openSession().load(schematic)

  fetchMock.mockResolvedValue(new Response("Bad gateway", { status: 502 }))

  expect(await openSession().load(schematic)).toEqual({ packs: [pack] })
})

it("reports an error while offline without a stored copy, then retries", async () => {
  offline()
  const textures = openSession()
  expect(await textures.load(schematic)).toEqual({
    packs: [],
    error: expect.stringContaining("Failed to fetch"),
  })

  online()
  expect(await textures.load(schematic)).toEqual({ packs: [pack] })
})

it("loads the pack when it cannot be stored", async () => {
  online()
  host.readOnly = true

  expect(await openSession().load(schematic)).toEqual({ packs: [pack] })
})

it("orders overlays above the vanilla pack, whichever arrives first", async () => {
  host.files.set("/articles/packs/local.zip", newerPack)
  host.resourcePacks = ["https://example.com/slow.zip", "packs/local.zip"]
  const slow = new Uint8Array([6])
  fetchMock.mockImplementation(async (url) => {
    if (url !== "https://example.com/slow.zip") return new Response(pack)
    await new Promise((resolve) => setTimeout(resolve, 5))
    return new Response(slow)
  })

  expect(await openSession().load(schematic)).toEqual({ packs: [pack, slow, newerPack] })
})

it("keeps the other packs and names the overlays that fail", async () => {
  online()
  host.files.set("/articles/good.zip", newerPack)
  host.resourcePacks = ["missing.zip", "http://example.com/insecure.zip", "good.zip"]

  const { packs, error } = await openSession().load(schematic)

  expect(packs).toEqual([pack, newerPack])
  expect(error).toContain("missing.zip")
  expect(error).toContain("http://example.com/insecure.zip")
  expect(fetchMock).toHaveBeenCalledOnce()
})

it("leaves the overlays out when the vanilla pack is missing", async () => {
  offline()
  host.files.set("/articles/good.zip", newerPack)
  host.resourcePacks = ["good.zip"]

  expect(await openSession().load(schematic)).toEqual({ packs: [], error: expect.any(String) })
})

it("uses configured packs alone when vanilla textures are off", async () => {
  host.vanillaTextures = false
  host.files.set("/articles/good.zip", newerPack)
  host.resourcePacks = ["good.zip"]

  expect(await openSession().load(schematic)).toEqual({ packs: [newerPack] })
  expect(fetchMock).not.toHaveBeenCalled()
})

it("puts the redstone display between the vanilla pack and the user's packs", async () => {
  const display = new Uint8Array([7])
  fetchMock.mockImplementation(
    async (url) => new Response(String(url).endsWith("/pack.zip") ? pack : display),
  )
  host.files.set("/articles/good.zip", newerPack)
  host.resourcePacks = ["good.zip"]
  host.redstoneDisplay = true

  expect(await openSession().load(schematic)).toEqual({ packs: [pack, display, newerPack] })
})

it("keeps the vanilla textures when the redstone display is unavailable", async () => {
  fetchMock.mockImplementation(async (url) =>
    String(url).endsWith("/pack.zip") ? new Response(pack) : new Response(null, { status: 404 }),
  )
  host.redstoneDisplay = true

  expect(await openSession().load(schematic)).toEqual({
    packs: [pack],
    error: expect.stringContaining("XK Redstone Display"),
  })
})

it("does not download the redstone display without the vanilla textures", async () => {
  host.vanillaTextures = false
  host.redstoneDisplay = true

  expect(await openSession().load(schematic)).toEqual({ packs: [] })
  expect(fetchMock).not.toHaveBeenCalled()
})

it("gives up on a stalled download, but not on a slow one", async () => {
  vi.useFakeTimers()
  try {
    /** One byte every 20 seconds, then the end or silence. */
    const respond = (ends: boolean) => {
      fetchMock.mockImplementation(async (_url, init) => {
        let sent = 0
        return new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason))
            },
            async pull(controller) {
              if (sent === 6) {
                if (ends) controller.close()
                else await new Promise(() => {})
                return
              }
              await new Promise((resolve) => setTimeout(resolve, 20_000))
              controller.enqueue(new Uint8Array([sent++]))
            },
          }),
        )
      })
    }

    respond(true)
    const slow = openSession().load(schematic)
    await vi.advanceTimersByTimeAsync(200_000)
    expect(await slow).toEqual({ packs: [new Uint8Array([0, 1, 2, 3, 4, 5])] })

    host.files.clear()
    respond(false)
    const stalled = openSession().load(schematic)
    await vi.advanceTimersByTimeAsync(200_000)
    expect(await stalled).toEqual({ packs: [], error: expect.stringContaining("stopped") })
  } finally {
    vi.useRealTimers()
  }
})

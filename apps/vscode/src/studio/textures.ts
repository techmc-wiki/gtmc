import * as vscode from "vscode"

const VANILLA_PACK = "https://www.techmc.wiki/pack.zip"
const MAX_PACK_MIB = 64
const STALL_MS = 30_000

async function download(url: string) {
  // Give up when nothing arrives for a while. A slow connection may take minutes for the whole pack.
  const stalled = new AbortController()
  const abort = () => stalled.abort(new Error(vscode.l10n.t("The download stopped responding.")))
  let timer = setTimeout(abort, STALL_MS)
  try {
    return await receive(url, stalled.signal, () => {
      clearTimeout(timer)
      timer = setTimeout(abort, STALL_MS)
    })
  } finally {
    clearTimeout(timer)
  }
}

async function receive(url: string, signal: AbortSignal, onProgress: () => void) {
  // The browser revalidates its cached copy by ETag. Setting If-None-Match here instead would
  // require a CORS preflight.
  const response = await fetch(url, { cache: "no-cache", credentials: "omit", signal })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)

  // Content-Length can be absent or wrong, so count what arrives.
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    onProgress()
    size += read.value.byteLength
    if (size > MAX_PACK_MIB * 1024 * 1024) {
      await reader.cancel()
      throw new Error(vscode.l10n.t("The resource pack is larger than {0} MiB.", MAX_PACK_MIB))
    }
    chunks.push(read.value)
  }

  const pack = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    pack.set(chunk, offset)
    offset += chunk.byteLength
  }
  return pack
}

/** Resource packs for block textures, shared by every studio panel. */
export class TexturePacks {
  /** Downloads in flight or complete, by URL. */
  private readonly downloads = new Map<string, Promise<Uint8Array>>()

  constructor(private readonly storage: vscode.Uri) {}

  /** Never rejects. Packs are lowest priority first. */
  async load(resource: vscode.Uri): Promise<{ packs: Uint8Array[]; error?: string }> {
    const config = vscode.workspace.getConfiguration("gtmc", resource)
    if (!config.get<boolean>("vanillaTextures", true)) return { packs: [] }
    try {
      return { packs: [await this.loadPack(VANILLA_PACK)] }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return { packs: [], error: vscode.l10n.t("Could not load block textures: {0}", reason) }
    }
  }

  private loadPack(url: string) {
    let pack = this.downloads.get(url)
    if (!pack) {
      pack = this.fetchPack(url)
      this.downloads.set(url, pack)
    }
    return pack
  }

  private async fetchPack(url: string) {
    let pack: Uint8Array
    try {
      pack = await download(url)
    } catch (error) {
      // A later panel tries the network again, even if the stored copy serves this one.
      this.downloads.delete(url)
      try {
        return await vscode.workspace.fs.readFile(await this.storedPack(url))
      } catch {
        throw error
      }
    }
    try {
      const file = await this.storedPack(url)
      await vscode.workspace.fs.createDirectory(this.storage)
      await vscode.workspace.fs.writeFile(file, pack)
    } catch {
      // The copy only serves later offline sessions. This one has the pack already.
    }
    return pack
  }

  private async storedPack(url: string) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url))
    const name = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    return vscode.Uri.joinPath(this.storage, `${name.join("")}.zip`)
  }
}

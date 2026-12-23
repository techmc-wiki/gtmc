import * as vscode from "vscode"

const VANILLA_PACK = "https://www.techmc.wiki/pack.zip"
/** By XeKr, CC BY-NC-ND 4.0. Users download the author's ZIP; the VSIX must not contain it. */
const REDSTONE_DISPLAY_PACK = "https://www.techmc.wiki/xk-redstone-display.zip"
const MAX_PACK_MIB = 64
const STALL_MS = 30_000

function tooLarge() {
  return new Error(vscode.l10n.t("The resource pack is larger than {0} MiB.", MAX_PACK_MIB))
}

function reasonOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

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
      throw tooLarge()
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

async function readWorkspacePack(path: string, resource: vscode.Uri) {
  // Source Control opens earlier versions under another scheme, but with the path of the file.
  const folder =
    vscode.workspace.getWorkspaceFolder(resource) ??
    vscode.workspace.workspaceFolders?.find(({ uri }) => resource.path.startsWith(`${uri.path}/`))
  if (!folder || /^[a-z][a-z\d+.-]*:/i.test(path)) {
    throw new Error(vscode.l10n.t("Use an https address or a path in the workspace folder."))
  }
  const file = vscode.Uri.joinPath(folder.uri, path)
  const { size } = await vscode.workspace.fs.stat(file)
  if (size > MAX_PACK_MIB * 1024 * 1024) throw tooLarge()
  return vscode.workspace.fs.readFile(file)
}

/** Resource packs for block textures, shared by every studio panel. */
export class TexturePacks {
  /** Downloads in flight or complete, by URL. */
  private readonly downloads = new Map<string, Promise<Uint8Array>>()

  constructor(private readonly storage: vscode.Uri) {}

  /** Never rejects. Packs are lowest priority first. */
  async load(resource: vscode.Uri): Promise<{ packs: Uint8Array[]; error?: string }> {
    const config = vscode.workspace.getConfiguration("gtmc", resource)
    const errors: string[] = []
    const overlay = async (source: string, load: () => PromiseLike<Uint8Array>) => {
      try {
        return await load()
      } catch (error) {
        errors.push(vscode.l10n.t("Cannot load {0}: {1}", source, reasonOf(error)))
      }
    }
    const sources = config.get<string[]>("resourcePacks", [])
    // VS Code only warns about a value of another type.
    const overlays = (Array.isArray(sources) ? sources : []).map((source) =>
      overlay(source, () =>
        /^https:/i.test(source) ? this.loadPack(source) : readWorkspacePack(source, resource),
      ),
    )
    const packs: Uint8Array[] = []
    if (config.get<boolean>("vanillaTextures", true)) {
      // Below the user's packs, which may change its look.
      if (config.get<boolean>("redstoneDisplay", false)) {
        overlays.unshift(overlay("XK Redstone Display", () => this.loadPack(REDSTONE_DISPLAY_PACK)))
      }
      try {
        packs.push(await this.loadPack(VANILLA_PACK))
      } catch (error) {
        // Overlays alone would leave most blocks without a model.
        const reason = reasonOf(error)
        return { packs, error: vscode.l10n.t("Could not load block textures: {0}", reason) }
      }
    }
    for (const pack of await Promise.all(overlays)) if (pack) packs.push(pack)
    return errors.length ? { packs, error: errors.join(" ") } : { packs }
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

import {
  createPonderResources,
  normalizeStoryBoards,
  overlayPonderResources,
  type PonderResources,
  type PonderResourcesJson,
  type PonderStoryBoard,
  readStructure,
  type StructureTemplate,
} from "@gtmc/ponder"
import { unzip, type Unzipped } from "fflate"

import { PONDER_RESOURCES_ROUTE, resolvePonderModule } from "@/lib/ponder/assets"

import type { PonderSceneSource } from "./source"

/** What the renderer draws blocks with. */
export interface PonderTextures {
  resources: PonderResources
  atlas: ImageBitmap
  /** Identifies `atlas` in `getAtlasTexture`. */
  atlasKey: string
}

interface VanillaResources extends PonderTextures {
  json: PonderResourcesJson
}

const OVERLAY_ENTRY = /^assets\/minecraft\/(?:blockstates|models\/block|textures\/block)\/.*[^/]$/

let resourcesPromise: Promise<VanillaResources> | undefined
const overlays = new WeakMap<Uint8Array, Promise<PonderTextures>>()

async function fetchAsset(url: string | URL): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Failed to load ${url} (HTTP ${response.status})`)
  return response
}

/** Vanilla resources. Scenes always use these, whichever textures the renderer draws with. */
export function loadPonderResources(): Promise<VanillaResources> {
  resourcesPromise ??= Promise.all([
    fetchAsset(`${PONDER_RESOURCES_ROUTE}/resources.json`).then(
      (response): Promise<PonderResourcesJson> => response.json(),
    ),
    fetchAsset(`${PONDER_RESOURCES_ROUTE}/atlas.png`).then((response) => response.blob()),
  ]).then(async ([json, blob]) => ({
    json,
    resources: createPonderResources(json),
    atlas: await createImageBitmap(blob),
    atlasKey: "ponder",
  }))

  return resourcesPromise
}

function unzipOverlay(zip: Uint8Array): Promise<Unzipped> {
  const { promise, resolve, reject } = Promise.withResolvers<Unzipped>()
  unzip(zip, { filter: ({ name }) => OVERLAY_ENTRY.test(name) }, (error, entries) => {
    if (error) reject(error)
    else resolve(entries)
  })
  return promise
}

async function overlayTextures(zip: Uint8Array): Promise<PonderTextures> {
  const [vanilla, pack] = await Promise.all([loadPonderResources(), unzipOverlay(zip)])
  const { resources, sprites } = overlayPonderResources(vanilla.json, pack)
  const bitmaps = await Promise.all(
    // The PNG bytes come from fflate, which never returns a SharedArrayBuffer.
    sprites.map(({ png }) => createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>]))),
  )

  const canvas = new OffscreenCanvas(vanilla.atlas.width, vanilla.atlas.height)
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Unable to create a canvas for the overlay atlas")
  context.imageSmoothingEnabled = false
  context.drawImage(vanilla.atlas, 0, 0)
  for (const [i, { x, y, width, height }] of sprites.entries()) {
    const bitmap = bitmaps[i]
    context.clearRect(x, y, width, height)
    context.drawImage(bitmap, 0, 0, width, height, x, y, width, height)
    bitmap.close()
  }

  return {
    resources: createPonderResources(resources),
    atlas: canvas.transferToImageBitmap(),
    atlasKey: "ponder-redstone-display",
  }
}

/** Vanilla textures, or vanilla with the overlay ZIP drawn over them. */
export function loadPonderTextures(zip: Uint8Array | null): Promise<PonderTextures> {
  if (!zip) return loadPonderResources()
  const cached = overlays.get(zip)
  if (cached) return cached
  const started = overlayTextures(zip)
  overlays.set(zip, started)
  started.catch(() => overlays.delete(zip))
  return started
}

export async function loadPonderModule(
  src: string,
  resources: PonderResources,
): Promise<{ storyBoards: PonderStoryBoard[]; templates: StructureTemplate[] }> {
  const asset = resolvePonderModule(src)
  if (!asset) throw new Error(`Invalid Ponder scene path: ${src}`)

  // Content builds publish these modules as static files; the article selects the URL at runtime.
  const { default: exported }: { default: unknown } = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ asset.url
  )
  const storyBoards = normalizeStoryBoards(exported)
  if (storyBoards.length === 0) {
    throw new Error(`Ponder scene module contains no storyboards: ${src}`)
  }
  const moduleUrl = new URL(asset.url, location.href)
  const templates = await Promise.all(
    storyBoards.map(async ({ schematic }) => {
      const response = await fetchAsset(new URL(schematic, moduleUrl))
      return readStructure(new Uint8Array(await response.arrayBuffer()), resources)
    }),
  )

  return { storyBoards, templates }
}

const moduleSceneSources = new Map<string, PonderSceneSource>()

export function moduleSceneSource(src: string): PonderSceneSource {
  let source = moduleSceneSources.get(src)
  if (!source) {
    source = {
      key: src,
      load: (resources) => loadPonderModule(src, resources),
    }
    moduleSceneSources.set(src, source)
  }
  return source
}

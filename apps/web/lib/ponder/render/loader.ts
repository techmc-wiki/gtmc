import {
  createPonderResources,
  normalizeStoryBoards,
  type PonderResources,
  type PonderResourcesJson,
  type PonderStoryBoard,
  readStructure,
  type StructureTemplate,
} from "@gtmc/ponder"

import { PONDER_RESOURCES_ROUTE, resolvePonderModule } from "@/lib/ponder/assets"

import type { PonderSceneSource } from "./source"

interface LoadedResources {
  resources: PonderResources
  atlas: ImageBitmap
}

let resourcesPromise: Promise<LoadedResources> | undefined

async function fetchAsset(url: string | URL): Promise<Response> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Failed to load ${url} (HTTP ${response.status})`)
  return response
}

export function loadPonderResources(): Promise<LoadedResources> {
  resourcesPromise ??= Promise.all([
    fetchAsset(`${PONDER_RESOURCES_ROUTE}/resources.json`).then(
      (response): Promise<PonderResourcesJson> => response.json(),
    ),
    fetchAsset(`${PONDER_RESOURCES_ROUTE}/atlas.png`).then((response) => response.blob()),
  ]).then(async ([json, blob]) => ({
    resources: createPonderResources(json),
    atlas: await createImageBitmap(blob),
  }))

  return resourcesPromise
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

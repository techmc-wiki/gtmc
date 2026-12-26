import { type LiveManifest, objectPath } from "@gtmc/microtiming/wire"

type LiveObjects = {
  blueprint: Uint8Array<ArrayBuffer>
  sidecar: Uint8Array<ArrayBuffer>
}

/** Where a player gets a live simulation: published files, or bytes already in memory. */
export interface LiveSource extends Pick<
  LiveManifest,
  "placementOffset" | "blockIndexes" | "bounds"
> {
  key: string
  /** Every call returns new buffers: the player transfers them to its worker. */
  load(signal: AbortSignal): Promise<LiveObjects>
}

async function objectBytes(
  root: string,
  path: string,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(`${root}/${path}`, { signal })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

export function publishedLiveSource(root: string, manifest: LiveManifest): LiveSource {
  const { placementOffset, blockIndexes, bounds } = manifest
  return {
    key: root,
    placementOffset,
    blockIndexes,
    bounds,
    async load(signal) {
      const [blueprint, sidecar] = await Promise.all([
        objectBytes(root, objectPath({ kind: "blueprint", ...manifest.blueprint }), signal),
        objectBytes(root, objectPath({ kind: "sidecar", ...manifest.sidecar }), signal),
      ])
      return { blueprint, sidecar }
    },
  }
}

export function localLiveSource(
  name: string,
  { blueprint, sidecar }: LiveObjects,
  { placementOffset, bounds }: Pick<LiveManifest, "placementOffset" | "bounds">,
): LiveSource {
  return {
    key: name,
    placementOffset,
    blockIndexes: {},
    bounds,
    load: async () => ({
      blueprint: new Uint8Array(blueprint),
      sidecar: new Uint8Array(sidecar),
    }),
  }
}

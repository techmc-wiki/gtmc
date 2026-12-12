import { type LiveManifest, objectPath } from "@gtmc/microtiming/wire"

type LiveWorkerObjects = {
  blueprint: Uint8Array<ArrayBuffer>
  sidecar: Uint8Array<ArrayBuffer>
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

/** Fetches the worker's blueprint and sidecar objects in parallel. */
export function loadLiveWorkerObjects(
  root: string,
  manifest: LiveManifest,
  signal: AbortSignal,
): Promise<LiveWorkerObjects> {
  return Promise.all([
    objectBytes(root, objectPath({ kind: "blueprint", ...manifest.blueprint }), signal),
    objectBytes(root, objectPath({ kind: "sidecar", ...manifest.sidecar }), signal),
  ]).then(([blueprint, sidecar]) => ({ blueprint, sidecar }))
}

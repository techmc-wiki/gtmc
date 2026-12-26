import { sha256 } from "#sha256"

import { SimError } from "../errors"
import type { LiveSidecar } from "../import/sidecar"
import {
  type Branch,
  canonicalBytes,
  type Change,
  type GraphTrack,
  type InteractionManifest,
  type LiveManifest,
  type Manifest,
  type ManifestNode,
  type NodeSnapshot,
  type Ref,
  type Sha,
  type Track,
} from "../wire"
import { type ObjectKind, objectPath } from "../wire/object-path"
import { declaredActions, type GraphProjection, type Run } from "./project"

export const GRAPH_BYTE_LIMIT = 32 * 1024 * 1024

export interface PublishedObject {
  kind: ObjectKind
  sha256: Sha
  bytes: Uint8Array
}

interface PublicationBase<M extends Manifest> {
  manifest: M
  manifestRef: Ref
  /** Content-addressed objects, deduplicated by object path. */
  objects: Map<string, PublishedObject>
}

/** Keeps the projected objects, so consumers never re-read bytes. */
export type GraphPublication = PublicationBase<InteractionManifest> &
  Pick<GraphProjection, "snapshots" | "runs">

export type Publication = GraphPublication | PublicationBase<LiveManifest>

function publicationObjects(onInsert?: (bytes: number) => void) {
  const objects = new Map<string, PublishedObject>()
  function put(kind: ObjectKind, bytes: Uint8Array): Ref {
    const sha = sha256(bytes)
    const object = { kind, sha256: sha, bytes }
    const path = objectPath(object)
    if (!objects.has(path)) {
      onInsert?.(bytes.length)
      objects.set(path, object)
    }
    return { sha256: sha, bytes: bytes.length }
  }
  return { objects, put }
}

export function publishLive(
  sidecar: LiveSidecar,
  blueprintBytes: Uint8Array,
  sidecarBytes: Uint8Array,
  cells: Change[],
): PublicationBase<LiveManifest> {
  const { objects, put } = publicationObjects()
  const manifest: LiveManifest = {
    mode: "live",
    blueprint: { ...put("blueprint", blueprintBytes), format: "litematic" },
    sidecar: { ...put("sidecar", sidecarBytes), format: "json" },
    placementOffset: sidecar.placementOffset,
    blockIndexes: {},
    bounds: sidecar.bounds,
    cold: {
      kind: "snapshot",
      object: put("snapshot", canonicalBytes({ cells } satisfies NodeSnapshot)),
    },
    actions: declaredActions(sidecar),
  }
  const manifestRef = put("manifest", canonicalBytes(manifest))
  return { manifest, manifestRef, objects }
}

export function publish(projection: GraphProjection, blueprintBytes: Uint8Array): GraphPublication {
  const { snapshots, runs } = projection
  let total = 0
  const { objects, put } = publicationObjects((bytes) => {
    total += bytes
    if (total > GRAPH_BYTE_LIMIT) {
      throw new SimError("E_GRAPH_BYTE_LIMIT", "published objects too large", {
        completed: total,
        limit: GRAPH_BYTE_LIMIT,
      })
    }
  })

  const blueprint = put("blueprint", blueprintBytes)
  const nodes: Record<Sha, ManifestNode> = {}
  for (const [id, snapshot] of snapshots) {
    const object = put("snapshot", canonicalBytes(snapshot))
    nodes[id] = { snapshot: { kind: "snapshot", object }, ...projection.manifest.nodes[id]! }
  }
  const publishTrack = (track: GraphTrack, { core, events, steps, view }: Run): Track => ({
    ...track,
    core: put("core", canonicalBytes(core)),
    events: put("events", canonicalBytes(events)),
    steps: put("steps", canonicalBytes(steps)),
    view: put("view", canonicalBytes(view)),
  })
  const branches: Record<Sha, Branch> = {}
  for (const [id, { lower, upper }] of runs) {
    const branch = projection.manifest.branches[id]!
    branches[id] =
      "track" in branch
        ? { ...branch, track: publishTrack(branch.track, lower) }
        : {
            ...branch,
            doorTracks: {
              lower: publishTrack(branch.doorTracks.lower, lower),
              upper: publishTrack(branch.doorTracks.upper, upper!),
            },
          }
  }
  const manifest: InteractionManifest = {
    ...projection.manifest,
    blueprint: { ...blueprint, format: "litematic" },
    nodes,
    branches,
  }
  const manifestRef = put("manifest", canonicalBytes(manifest))
  return { manifest, manifestRef, objects, snapshots, runs }
}

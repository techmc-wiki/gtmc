import { isRecord, objectPath } from "../wire"
import type {
  Branch,
  BranchHalves,
  Change,
  Core,
  GraphManifest,
  InteractionManifest,
  Manifest,
  NodeSnapshot,
  QueueSeed,
  Sha,
  Step,
  Track,
  TraceViewFrame,
} from "../wire"

/** Both runs of a door branch; non-door branches have no upper half. */
export type BranchCores = BranchHalves<Core>

/** A branch half that can be played. */
export type CoreHalf = "lower" | "upper"

/**
 * A published simulation, loaded by content address.
 *
 * The manifest and each node's snapshot are eager: the player builds its first
 * scene at construction. Cores, steps, and trace views are per-run payloads
 * fetched on demand, and raw events never reach the browser.
 */
export interface SimPublication {
  /** Publication base URL without a trailing slash. */
  root: string
  manifest: GraphManifest
  /** Display cells of each node that was published as a snapshot, by node ID. */
  nodeCells: Map<string, Change[]>
  /** Scheduled ticks and block events waiting at each node, by node ID. */
  nodeQueues: Map<string, QueueSeed>
  /** Cores already fetched for a branch, keyed by branch ID. */
  branchCores: Map<Sha, BranchCores>
}

export function publicationOf(
  root: string,
  manifest: GraphManifest,
  nodeCells: Map<string, Change[]>,
  nodeQueues: Map<string, QueueSeed>,
  branchCores: Map<Sha, BranchCores>,
): SimPublication {
  return { root, manifest, nodeCells, nodeQueues, branchCores }
}

function missing(root: string, what: string): Error {
  return new Error(`publication at ${root}: ${what} is missing`)
}

async function fetchUnknown(root: string, url: string, what: string): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url)
  } catch {
    throw missing(root, what)
  }
  if (!response.ok) throw missing(root, what)
  try {
    return await response.json()
  } catch {
    throw missing(root, what)
  }
}

export async function loadManifest(root: string, sha256: Sha): Promise<Manifest> {
  const value = await fetchUnknown(
    root,
    `${root}/${objectPath({ kind: "manifest", sha256 })}`,
    "manifest",
  )
  if (!isRecord(value)) throw missing(root, "manifest")
  if (value.mode === "live") return value as unknown as Manifest
  if (
    !isRecord(value.nodes) ||
    !isRecord(value.branches) ||
    !isRecord(value.bounds) ||
    !Array.isArray(value.bounds.min) ||
    !Array.isArray(value.bounds.max) ||
    typeof value.defaultRootNodeId !== "string"
  ) {
    throw missing(root, "manifest")
  }
  return value as unknown as InteractionManifest
}

function withSnapshots(
  root: string,
  manifest: GraphManifest,
  snapshots: Iterable<readonly [Sha, NodeSnapshot]>,
): SimPublication {
  const nodeCells = new Map<string, Change[]>()
  const nodeQueues = new Map<string, QueueSeed>()
  for (const [id, { cells, blockTicks = [], blockEvents = [] }] of snapshots) {
    nodeCells.set(id, cells)
    nodeQueues.set(id, { blockTicks, blockEvents })
  }
  return publicationOf(root, manifest, nodeCells, nodeQueues, new Map())
}

/** Loads every node snapshot belonging to the graph manifest. */
export async function loadSimPublication(
  root: string,
  manifest: InteractionManifest,
): Promise<SimPublication> {
  const nodeEntries = await Promise.all(
    Object.entries(manifest.nodes).map(async ([nodeId, node]): Promise<[string, NodeSnapshot]> => {
      const what = `snapshot for node ${nodeId}`
      const raw = await fetchUnknown(
        root,
        `${root}/${node.snapshot.object.sha256}/snapshot.json`,
        what,
      )
      if (!isRecord(raw) || !Array.isArray(raw.cells)) throw missing(root, what)
      return [nodeId, raw as unknown as NodeSnapshot]
    }),
  )
  return withSnapshots(root, manifest, nodeEntries)
}

/** The track carrying the half being played; single-track branches only have a lower half. */
function trackOf(root: string, branch: Branch, half: CoreHalf, what: string): Track {
  if ("track" in branch) {
    if (half === "upper") throw missing(root, `upper ${what}`)
    return branch.track
  }
  return branch.doorTracks[half]
}

/** How the payload is named in an error: a single-track branch has no half prefix. */
function partOf(branch: Branch, half: CoreHalf, what: string): string {
  return "track" in branch ? what : `${half} ${what}`
}

export async function loadBranchCore(root: string, branch: Branch, half: CoreHalf): Promise<Core> {
  const track = trackOf(root, branch, half, "core")
  const what = partOf(branch, half, "core")

  const raw = await fetchUnknown(root, `${root}/${track.core.sha256}/core.json`, what)
  if (!isRecord(raw) || !isRecord(raw.entryFrame) || !Array.isArray(raw.frames)) {
    throw missing(root, what)
  }
  return raw as unknown as Core
}

export async function loadBranchSteps(
  root: string,
  branch: Branch,
  half: CoreHalf = "lower",
): Promise<Step[]> {
  const track = trackOf(root, branch, half, "steps")
  const what = partOf(branch, half, "steps")
  const raw = await fetchUnknown(root, `${root}/${track.steps.sha256}/steps.json`, what)
  if (!Array.isArray(raw)) throw missing(root, what)
  return raw as Step[]
}

export async function loadBranchView(
  root: string,
  branch: Branch,
  half: CoreHalf = "lower",
): Promise<TraceViewFrame[]> {
  const track = trackOf(root, branch, half, "view")
  const what = partOf(branch, half, "view")
  const raw = await fetchUnknown(root, `${root}/${track.view.sha256}/view.json`, what)
  if (!Array.isArray(raw)) throw missing(root, what)
  return raw as TraceViewFrame[]
}

/** What a player needs of one run. */
export type RunPayload = { core: Core; steps: Step[]; view: TraceViewFrame[] }

/** Where a player gets a graph simulation: published files, or objects already in memory. */
export interface GraphSource {
  load(): Promise<SimPublication>
  run(branchId: Sha, half: CoreHalf): Promise<RunPayload>
}

export function publishedSource(root: string, manifest: InteractionManifest): GraphSource {
  return {
    load: () => loadSimPublication(root, manifest),
    async run(branchId, half) {
      const branch = manifest.branches[branchId]
      if (!branch) throw missing(root, `branch ${branchId}`)
      const [core, steps, view] = await Promise.all([
        loadBranchCore(root, branch, half),
        loadBranchSteps(root, branch, half),
        loadBranchView(root, branch, half),
      ])
      return { core, steps, view }
    },
  }
}

/** A graph simulated on this device, as posted by the simulation worker. */
export type LocalGraph = {
  manifest: GraphManifest
  snapshots: ReadonlyMap<Sha, NodeSnapshot>
  runs: ReadonlyMap<Sha, BranchHalves<RunPayload>>
}

export function localSource(name: string, { manifest, snapshots, runs }: LocalGraph): GraphSource {
  return {
    load: async () => withSnapshots(name, manifest, snapshots),
    async run(branchId, half) {
      const run = runs.get(branchId)?.[half]
      if (!run) throw missing(name, `${half} run of branch ${branchId}`)
      return run
    },
  }
}

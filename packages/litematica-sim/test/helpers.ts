import { expect } from "vite-plus/test"

import { compile, type Publication, SimError } from "../src/index"
import type { Branch, Core, Events, Pos, Ref, Track, TraceEvent } from "../src/wire"
import { json, litematic } from "./litematic"

/** The verification corpus domain: one logical chunk around `(5, 65, 5)`. */
export const BOUNDS = { min: [2, 63, 2], max: [13, 69, 13] } satisfies { min: Pos; max: Pos }

/**
 * A one-region blueprint holding exactly the listed cells (everything else air), plus block
 * entities at absolute positions.
 */
export function blueprintOf(
  cells: [Pos, string][],
  blockEntities: [Pos, Record<string, number | string>][] = [],
): Uint8Array {
  const min = [0, 1, 2].map((a) => Math.min(...cells.map(([p]) => p[a]!))) as Pos
  const max = [0, 1, 2].map((a) => Math.max(...cells.map(([p]) => p[a]!))) as Pos
  const palette = ["minecraft:air", ...new Set(cells.map(([, s]) => s))]
  const at = new Map(cells.map(([p, s]) => [p.join(), palette.indexOf(s)]))
  return litematic([
    {
      position: min,
      size: max.map((c, a) => c - min[a]! + 1) as Pos,
      palette,
      block: (x, y, z) => at.get([x + min[0], y + min[1], z + min[2]].join()) ?? 0,
      tileEntities: blockEntities.map(([p, data]) => ({
        pos: p.map((c, a) => c - min[a]!) as Pos,
        data,
      })),
    },
  ])
}

export function compileWith(
  cells: [Pos, string][],
  sidecar: object,
  blockEntities: [Pos, Record<string, number | string>][] = [],
): Publication {
  return compile({
    blueprint: blueprintOf(cells, blockEntities),
    sidecar: json({ version: 1, bounds: BOUNDS, ...sidecar }),
  })
}

export function load<T>(pub: Publication, ref: Ref): T {
  return JSON.parse(new TextDecoder().decode(pub.objects.get(ref.sha256)!.bytes)) as T
}

export function readTrack(pub: Publication, track: Track) {
  return {
    core: load<Core>(pub, track.core),
    events: load<Events>(pub, track.events),
    durationGt: track.durationGt,
  }
}

export function trackOf(pub: Publication, branch: Branch) {
  if (!("track" in branch)) throw new Error("expected a single track")
  return readTrack(pub, branch.track)
}

/** The branch leaving the node that `label`'s root action leads from, by action ID. */
export function branchFor(pub: Publication, sourceNodeId: string, actionId: string): Branch {
  const node = pub.manifest.nodes[sourceNodeId]!
  if (!("on" in node)) throw new Error("not a root")
  return pub.manifest.branches[node.on[actionId]!]!
}

export function childrenOf(frame: TraceEvent[], parent: TraceEvent) {
  return frame.filter((e) => e.parent?.[0] === parent.tick && e.parent[1] === parent.seq)
}

export function expectCode(fn: () => unknown, code: string): SimError {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(SimError)
    expect((error as SimError).code).toBe(code)
    return error as SimError
  }
  throw new Error(`expected ${code}`)
}

/** Compact labels for a frame's direct children of `parent`, for order assertions. */
export function steps(frame: TraceEvent[], parent: TraceEvent): string[] {
  return childrenOf(frame, parent).map((e) => {
    switch (e.kind) {
      case "world.write":
        return `W ${e.targetPos} ${e.flags}`
      case "nc.call":
        return `NC ${e.updateCore ?? e.targetPos}`
      case "pp.call":
        return `PP ${e.updateCore ?? e.targetPos}`
      case "scheduled.enqueue":
        return `TT+ ${e.item.pos} ${e.item.triggerTick}`
      case "blockEvent.enqueue":
        return `BE+ ${e.key.pos}`
      default:
        return e.kind
    }
  })
}

/** Collapses runs of identical labels, e.g. six PP calls into one `PP p ×6`. */
export function runs(labels: string[]): string[] {
  const out: string[] = []
  let count = 0
  labels.forEach((l, i) => {
    count++
    if (labels[i + 1] !== l) {
      out.push(count > 1 ? `${l} ×${count}` : l)
      count = 0
    }
  })
  return out
}

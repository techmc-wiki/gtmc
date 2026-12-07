import { type Vec3, AABB, type BlockPos, type Direction, type PonderPalette } from "../../math"

/** Screen-space-ready outline segment; depths come from the endpoints. */
export interface OutlineSegment {
  x1: number
  y1: number
  z1: number
  x2: number
  y2: number
  z2: number
  color: PonderPalette
  alpha: number
  width: number
}

export const OUTLINE_WIDTH = 1 / 16
export const BIG_LINE_WIDTH = 1 / 8

const FADE_OUT_TICKS = 8

interface OutlineEntryBase {
  color: PonderPalette
  width: number
  /** Set back to 1 every time an instruction refreshes the entry. */
  ticksLeft: number
  /** Counts ticks after the last refresh; the entry fades over 8 ticks. */
  fadeOut: number
}

interface ClusterEntry extends OutlineEntryBase {
  kind: "cluster"
  edges: Float32Array
}

interface AabbEntry extends OutlineEntryBase {
  kind: "aabb"
  box: AABB
  target: AABB
}

interface LineEntry extends OutlineEntryBase {
  kind: "line"
  from: Vec3
  to: Vec3
}

type OutlineEntry = ClusterEntry | AabbEntry | LineEntry

/**
 * Draws transient outlines requested by scene instructions.
 *
 * Entries are keyed by the author's slot so an instruction can refresh the same
 * outline each tick; once the instruction completes, the entry fades out over
 * eight ticks and is dropped.
 */
export class Outliner {
  private readonly entries = new Map<unknown, OutlineEntry>()

  clear(): void {
    this.entries.clear()
  }

  showCluster(color: PonderPalette, slot: unknown, positions: Iterable<BlockPos>): void {
    this.entries.set(slot, {
      kind: "cluster",
      color,
      width: OUTLINE_WIDTH,
      ticksLeft: 1,
      fadeOut: 0,
      edges: clusterEdges(positions),
    })
  }

  showAabb(color: PonderPalette, slot: unknown, box: AABB): void {
    const existing = this.entries.get(slot)
    // `tick()` decrements `ticksLeft` before instructions run, so an entry
    // refreshed on the previous tick has none left but is still alive
    // (`fadeOut` stays 0). Reuse its box so the outline can chase the new one.
    if (existing?.kind === "aabb" && existing.fadeOut === 0) {
      existing.target = box
      existing.color = color
      existing.width = OUTLINE_WIDTH
      existing.ticksLeft = 1
      existing.fadeOut = 0
      return
    }

    this.entries.set(slot, {
      kind: "aabb",
      color,
      width: OUTLINE_WIDTH,
      ticksLeft: 1,
      fadeOut: 0,
      box,
      target: box,
    })
  }

  showLine(color: PonderPalette, slot: unknown, from: Vec3, to: Vec3, width: number): void {
    this.entries.set(slot, {
      kind: "line",
      color,
      width,
      ticksLeft: 1,
      fadeOut: 0,
      from,
      to,
    })
  }

  tick(): void {
    for (const [slot, entry] of this.entries) {
      if (entry.kind === "aabb") {
        entry.box = lerpAabb(entry.box, entry.target, 0.5)
      }

      if (entry.ticksLeft > 0) {
        entry.ticksLeft -= 1
        continue
      }

      entry.fadeOut += 1
      if (entry.fadeOut > FADE_OUT_TICKS) this.entries.delete(slot)
    }
  }

  segments(): OutlineSegment[] {
    const result: OutlineSegment[] = []

    for (const entry of this.entries.values()) {
      const alpha = entry.fadeOut === 0 ? 1 : Math.max(0, 1 - entry.fadeOut / FADE_OUT_TICKS)

      switch (entry.kind) {
        case "cluster": {
          for (let i = 0; i < entry.edges.length; i += 6) {
            result.push({
              x1: entry.edges[i],
              y1: entry.edges[i + 1],
              z1: entry.edges[i + 2],
              x2: entry.edges[i + 3],
              y2: entry.edges[i + 4],
              z2: entry.edges[i + 5],
              color: entry.color,
              alpha,
              width: entry.width,
            })
          }
          break
        }
        case "aabb": {
          const { min, max } = entry.box
          const corners: [number, number, number][] = [
            [min.x, min.y, min.z],
            [max.x, min.y, min.z],
            [max.x, min.y, max.z],
            [min.x, min.y, max.z],
            [min.x, max.y, min.z],
            [max.x, max.y, min.z],
            [max.x, max.y, max.z],
            [min.x, max.y, max.z],
          ]
          for (const [a, b] of AABB_EDGES) {
            const from = corners[a]
            const to = corners[b]
            result.push({
              x1: from[0],
              y1: from[1],
              z1: from[2],
              x2: to[0],
              y2: to[1],
              z2: to[2],
              color: entry.color,
              alpha,
              width: entry.width,
            })
          }
          break
        }
        case "line": {
          result.push({
            x1: entry.from.x,
            y1: entry.from.y,
            z1: entry.from.z,
            x2: entry.to.x,
            y2: entry.to.y,
            z2: entry.to.z,
            color: entry.color,
            alpha,
            width: entry.width,
          })
          break
        }
      }
    }

    return result
  }
}

const AABB_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
]

function lerpAabb(from: AABB, to: AABB, t: number): AABB {
  return new AABB(
    [
      from.min.x + (to.min.x - from.min.x) * t,
      from.min.y + (to.min.y - from.min.y) * t,
      from.min.z + (to.min.z - from.min.z) * t,
    ],
    [
      from.max.x + (to.max.x - from.max.x) * t,
      from.max.y + (to.max.y - from.max.y) * t,
      from.max.z + (to.max.z - from.max.z) * t,
    ],
  )
}

const FACE_CORNERS: Record<Direction, readonly [number, number, number][]> = {
  down: [
    [0, 0, 0],
    [1, 0, 0],
    [1, 0, 1],
    [0, 0, 1],
  ],
  up: [
    [0, 1, 0],
    [1, 1, 0],
    [1, 1, 1],
    [0, 1, 1],
  ],
  north: [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ],
  south: [
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
  west: [
    [0, 0, 0],
    [0, 0, 1],
    [0, 1, 1],
    [0, 1, 0],
  ],
  east: [
    [1, 0, 0],
    [1, 0, 1],
    [1, 1, 1],
    [1, 1, 0],
  ],
}

const FACE_NEIGHBOR: Record<Direction, readonly [number, number, number]> = {
  down: [0, -1, 0],
  up: [0, 1, 0],
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  east: [1, 0, 0],
}

const DIRECTION_ORDER: readonly Direction[] = ["down", "up", "north", "south", "west", "east"]

interface EdgeRecord {
  from: [number, number, number]
  to: [number, number, number]
  counts: Map<Direction, number>
}

/**
 * Extracts the visible edges of a cluster of blocks: boundary faces contribute
 * edges, and an edge survives when some face normal only uses it once. Coplanar
 * faces that continue across an edge therefore hide the seam.
 */
export function clusterEdges(positions: Iterable<BlockPos>): Float32Array {
  const present = new Set<string>()
  const listed: BlockPos[] = []
  for (const pos of positions) {
    present.add(pos.key())
    listed.push(pos)
  }

  const edges = new Map<string, EdgeRecord>()

  for (const pos of listed) {
    for (const direction of DIRECTION_ORDER) {
      const normal = FACE_NEIGHBOR[direction]
      const neighbor = `${pos.x + normal[0]},${pos.y + normal[1]},${pos.z + normal[2]}`
      if (present.has(neighbor)) continue

      const corners = FACE_CORNERS[direction].map(([dx, dy, dz]): [number, number, number] => [
        pos.x + dx,
        pos.y + dy,
        pos.z + dz,
      ])

      for (let i = 0; i < 4; i += 1) {
        addEdge(edges, corners[i], corners[(i + 1) % 4], direction)
      }
    }
  }

  const kept: EdgeRecord[] = []
  for (const edge of edges.values()) {
    for (const count of edge.counts.values()) {
      if (count === 1) {
        kept.push(edge)
        break
      }
    }
  }

  const result = new Float32Array(kept.length * 6)
  let offset = 0
  for (const edge of kept) {
    result[offset] = edge.from[0]
    result[offset + 1] = edge.from[1]
    result[offset + 2] = edge.from[2]
    result[offset + 3] = edge.to[0]
    result[offset + 4] = edge.to[1]
    result[offset + 5] = edge.to[2]
    offset += 6
  }
  return result
}

function addEdge(
  edges: Map<string, EdgeRecord>,
  a: [number, number, number],
  b: [number, number, number],
  direction: Direction,
): void {
  const [from, to] = comparePoints(a, b) <= 0 ? [a, b] : [b, a]
  const key = `${from[0]},${from[1]},${from[2]}|${to[0]},${to[1]},${to[2]}`

  let edge = edges.get(key)
  if (edge === undefined) {
    edge = { from, to, counts: new Map() }
    edges.set(key, edge)
  }
  edge.counts.set(direction, (edge.counts.get(direction) ?? 0) + 1)
}

function comparePoints(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

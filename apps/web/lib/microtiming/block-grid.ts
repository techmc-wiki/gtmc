import type { Change, Pos } from "@gtmc/microtiming/wire"

type Vec = readonly [number, number, number]

/** Blocks of one `CHUNK`-sided cube. Empty space between distant regions has no chunk. */
interface Chunk {
  readonly min: Pos
  readonly states: Map<number, string>
}

export type BlockGrid = readonly Chunk[]

export interface BlockHit {
  readonly at: Pos
  readonly state: string
  /** The cell the ray came from, on the other side of the face it hit. */
  readonly against: Pos
}

const CHUNK = 16
const AXES = [0, 1, 2] as const

const indexIn = ({ min }: Chunk, [x, y, z]: Vec) =>
  ((x - min[0]) * CHUNK + y - min[1]) * CHUNK + z - min[2]

const chunkStart = (value: number) => Math.floor(value / CHUNK) * CHUNK

export function blockGrid(cells: readonly Change[]): BlockGrid {
  const chunks = new Map<string, Chunk>()
  let chunk: Chunk | undefined
  for (const { pos, state } of cells) {
    if (state === null) continue
    const min: Pos = [chunkStart(pos[0]), chunkStart(pos[1]), chunkStart(pos[2])]
    // Neighbours in the list mostly share a chunk, so most cells skip the string key.
    if (!chunk || AXES.some((axis) => chunk!.min[axis] !== min[axis])) {
      const key = min.join()
      chunk = chunks.get(key)
      if (!chunk) chunks.set(key, (chunk = { min, states: new Map() }))
    }
    chunk.states.set(indexIn(chunk, pos), state)
  }
  return [...chunks.values()]
}

/** Where the ray is inside the chunk, and the axis of the face it entered through. */
function crossing({ min }: Chunk, origin: Vec, direction: Vec) {
  let near = -Infinity
  let far = Infinity
  let axis: 0 | 1 | 2 = 0
  for (const a of AXES) {
    const lower = min[a] - origin[a]
    const upper = lower + CHUNK
    if (direction[a] === 0) {
      if (lower > 0 || upper <= 0) return null
      continue
    }
    const enter = (direction[a] > 0 ? lower : upper) / direction[a]
    const exit = (direction[a] > 0 ? upper : lower) / direction[a]
    if (enter > near) {
      near = enter
      axis = a
    }
    far = Math.min(far, exit)
  }
  near = Math.max(near, 0)
  return far > near ? { near, axis } : null
}

function walk(
  chunk: Chunk,
  origin: Vec,
  direction: Vec,
  near: number,
  entered: 0 | 1 | 2,
): BlockHit | null {
  const { min, states } = chunk
  // Rounding can put the entry point just outside the chunk.
  const cell = AXES.map((a) =>
    Math.min(min[a] + CHUNK - 1, Math.max(min[a], Math.floor(origin[a] + direction[a] * near))),
  ) as Pos
  let axis = entered
  for (;;) {
    const state = states.get(indexIn(chunk, cell))
    // The eye sees out of the block it stands in, as the renderer draws no inner faces.
    if (state !== undefined && AXES.some((a) => cell[a] !== Math.floor(origin[a]))) {
      const against: Pos = [...cell]
      against[axis] -= Math.sign(direction[axis])
      return { at: cell, state, against }
    }
    let next = Infinity
    for (const a of AXES) {
      if (direction[a] === 0) continue
      const boundary = direction[a] > 0 ? cell[a] + 1 : cell[a]
      const distance = (boundary - origin[a]) / direction[a]
      if (distance < next) {
        next = distance
        axis = a
      }
    }
    cell[axis] += Math.sign(direction[axis])
    if (cell[axis] < min[axis] || cell[axis] >= min[axis] + CHUNK) return null
  }
}

/** The first block along the ray, or `null`. The block that contains `origin` does not count. */
export function castRay(grid: BlockGrid, origin: Vec, direction: Vec): BlockHit | null {
  const crossed = grid
    .flatMap((chunk) => {
      const entry = crossing(chunk, origin, direction)
      return entry ? [{ chunk, ...entry }] : []
    })
    .toSorted((a, b) => a.near - b.near)
  for (const { chunk, near, axis } of crossed) {
    const hit = walk(chunk, origin, direction, near, axis)
    if (hit) return hit
  }
  return null
}

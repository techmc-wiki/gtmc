import type { Dir, Pos } from "../wire"

export const OFFSET: Record<Dir, Pos> = {
  west: [-1, 0, 0],
  east: [1, 0, 0],
  down: [0, -1, 0],
  up: [0, 1, 0],
  north: [0, 0, -1],
  south: [0, 0, 1],
}

export const OPPOSITE: Record<Dir, Dir> = {
  west: "east",
  east: "west",
  down: "up",
  up: "down",
  north: "south",
  south: "north",
}

/** `NeighborUpdater.UPDATE_ORDER`: the NC order. */
export const NC_ORDER: readonly Dir[] = ["west", "east", "down", "up", "north", "south"]
/** `AbstractBlock.DIRECTIONS`: the PP order. */
export const PP_ORDER: readonly Dir[] = ["west", "east", "north", "south", "down", "up"]

export function offset(p: Pos, d: Dir, n = 1): Pos {
  const o = OFFSET[d]
  return [p[0] + o[0] * n, p[1] + o[1] * n, p[2] + o[2] * n]
}

export function samePos(a: Pos, b: Pos): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

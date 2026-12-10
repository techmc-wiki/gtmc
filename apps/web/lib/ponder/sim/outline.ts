// Corner `i` of a unit cube is offset by bit 0 on x, bit 1 on y, bit 2 on z.
export const CUBE_EDGES: readonly (readonly [number, number])[] = Array.from(
  { length: 8 },
  (_, i) => [1, 2, 4].filter((bit) => (i & bit) === 0).map((bit) => [i, i | bit] as const),
).flat()

function cross(o: [number, number], a: [number, number], b: [number, number]): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
}

function hullChain(input: [number, number][]): [number, number][] {
  const hull: [number, number][] = []
  for (const point of input) {
    while (hull.length >= 2 && cross(hull.at(-2)!, hull.at(-1)!, point) <= 0) hull.pop()
    hull.push(point)
  }
  hull.pop()
  return hull
}

export function convexHull(points: [number, number][]): [number, number][] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  return [...hullChain(sorted), ...hullChain(sorted.toReversed())]
}

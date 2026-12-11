export type Point = readonly [number, number]

export interface Rect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export type CalloutSide = "left" | "right" | "top" | "bottom"

export interface Callout {
  /** Stable identity, so a label keeps its spot while the camera moves. */
  readonly key: string
  /** Screen point the leader starts from. */
  readonly anchor: Point
  readonly width: number
  readonly height: number
}

export interface CalloutPlacement {
  readonly side: CalloutSide
  /** Names the candidate chosen; pass it back through `previous` next frame. */
  readonly spot: string
  /** Leader: `anchor` -> `elbow` -> `end`, then the label. */
  readonly elbow: Point
  readonly end: Point
  readonly label: Rect
}

/** Rise above or below the anchors (`up`/`down`), or reach beside them (`level`), in CSS pixels. */
const STEPS = [24, 36, 52, 72]
/** Columns above or below stand off sideways by this much of their rise. */
const SLANT = 0.6
/** The run straight into a label from its elbow. */
const RUN = 10
const GAP = 4
/** Anchors this many label rows apart, or closer, share one pair of lines. */
const GROUP_ROWS = 3

/** Per label, for a column: above the anchors first, then beside them, then below. */
const MODES: readonly { mode: string; dy: -1 | 0 | 1; cost: number }[] = [
  { mode: "up", dy: -1, cost: 0 },
  { mode: "level", dy: 0, cost: 8 },
  { mode: "down", dy: 1, cost: 20 },
]
/** A row is centred over or under its anchors. */
const ROW_MODES = [MODES[1]!]

/**
 * Columns stand left or right of their anchors, rows above or below; a group splits
 * between the two of a pair. Costs are per label: right first, then top, left, bottom.
 */
const SIDES: Readonly<Record<CalloutSide, { row: boolean; sign: 1 | -1; cost: number }>> = {
  right: { row: false, sign: 1, cost: 0 },
  top: { row: true, sign: -1, cost: 3 },
  left: { row: false, sign: -1, cost: 6 },
  bottom: { row: true, sign: 1, cost: 12 },
}
const PAIRS: readonly (readonly [CalloutSide, CalloutSide])[] = [
  ["left", "right"],
  ["top", "bottom"],
]

// Penalties, weighed against each other; only their order matters.
const LABEL_OVERLAP = 1e6
const LEADER_THROUGH_LABEL = 400
const LEADER_CROSSING = 150
const OBSTACLE_OVERLAP = 300
const OFFSCREEN = 300
const PER_PIXEL_LEADER = 0.25
/** Bonus per label keeping last frame's spot, so labels do not flicker while the camera moves. */
const KEEP_SPOT = 15

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return w > 0 && h > 0 ? w * h : 0
}

const inflate = (r: Rect, by: number): Rect => ({
  left: r.left - by,
  top: r.top - by,
  right: r.right + by,
  bottom: r.bottom + by,
})

const cross = (o: Point, a: Point, b: Point) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
}

function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  const inside = ([x, y]: Point) => x > r.left && x < r.right && y > r.top && y < r.bottom
  if (inside(a) || inside(b)) return true
  const corners: Point[] = [
    [r.left, r.top],
    [r.right, r.top],
    [r.right, r.bottom],
    [r.left, r.bottom],
  ]
  return corners.some((corner, i) => segmentsCross(a, b, corner, corners[(i + 1) % 4]!))
}

/** Callouts whose labels would crowd one another, joined transitively; lowest group first. */
function groupsOf(callouts: readonly Callout[]): number[][] {
  const parent = callouts.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)))
  for (const [i, a] of callouts.entries()) {
    for (const [j, b] of callouts.entries()) {
      if (j <= i) continue
      const near =
        Math.abs(a.anchor[0] - b.anchor[0]) < (a.width + b.width) / 2 + GAP &&
        Math.abs(a.anchor[1] - b.anchor[1]) < GROUP_ROWS * (Math.max(a.height, b.height) + GAP)
      if (near) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, number[]>()
  for (const i of callouts.keys()) {
    const root = find(i)
    groups.set(root, [...(groups.get(root) ?? []), i])
  }
  const lowest = (group: number[]) => Math.max(...group.map((i) => callouts[i]!.anchor[1]))
  return [...groups.values()].toSorted((a, b) => lowest(b) - lowest(a))
}

type Placed = { elbow: Point; end: Point; label: Rect }

/**
 * Labels stacked in one aligned column beside, above or below the anchors.
 *
 * Rows go to anchors top to bottom; any two leaders that still cross swap rows. A swap
 * makes the leaders strictly shorter in total, so the untangling ends, with no leader
 * crossing another. The level runs all start on one vertical line past every anchor,
 * so they cannot cross the slanted parts either.
 */
function column(members: readonly Callout[], sx: 1 | -1, dy: -1 | 0 | 1, step: number): Placed[] {
  const pitch = Math.max(...members.map((member) => member.height)) + GAP
  const xs = members.map((member) => member.anchor[0])
  const ys = members.map((member) => member.anchor[1])
  const reach = dy === 0 ? step : step * SLANT
  const x = sx > 0 ? Math.max(...xs) + reach : Math.min(...xs) - reach
  const span = (members.length - 1) * pitch
  const top =
    dy < 0
      ? Math.min(...ys) - step - span
      : dy > 0
        ? Math.max(...ys) + step
        : ys.reduce((sum, y) => sum + y, 0) / ys.length - span / 2
  const elbowX = x - sx * RUN
  const rows: number[] = Array.from({ length: members.length })
  const topDown = members
    .map((_, index) => index)
    .toSorted((a, b) => ys[a]! - ys[b]! || sx * (xs[b]! - xs[a]!))
  for (const [k, i] of topDown.entries()) rows[i] = top + k * pitch
  for (let swapped = true; swapped;) {
    swapped = false
    for (const [i, a] of members.entries()) {
      for (const [j, b] of members.entries()) {
        if (j <= i) continue
        if (segmentsCross(a.anchor, [elbowX, rows[i]!], b.anchor, [elbowX, rows[j]!])) {
          ;[rows[i], rows[j]] = [rows[j]!, rows[i]!]
          swapped = true
        }
      }
    }
  }
  return members.map(({ width, height }, i) => {
    const y = rows[i]!
    const left = sx > 0 ? x : x - width
    return {
      elbow: [elbowX, y],
      end: [x, y],
      label: { left, top: y - height / 2, right: left + width, bottom: y + height / 2 },
    }
  })
}

const transpose = ([x, y]: Point): Point => [y, x]

/** A row is a column with the axes swapped. */
function line(
  members: readonly Callout[],
  side: CalloutSide,
  dy: -1 | 0 | 1,
  step: number,
): Placed[] {
  const { row, sign } = SIDES[side]
  if (!row) return column(members, sign, dy, step)
  const swapped = members.map((m) => ({
    ...m,
    anchor: transpose(m.anchor),
    width: m.height,
    height: m.width,
  }))
  return column(swapped, sign, dy, step).map(({ elbow, end, label }) => ({
    elbow: transpose(elbow),
    end: transpose(end),
    label: { left: label.top, top: label.left, right: label.bottom, bottom: label.right },
  }))
}

/**
 * Places a label for each callout at the end of a bent leader line.
 *
 * Callouts close together form a group, split at one point of their order along an
 * axis: left to right into a left and a right column, or top to bottom into a top and
 * a bottom row. Each line is aligned, keeps its anchors' order and crosses no
 * leaders. Every split and, for each line, a side of the anchors and a distance are
 * tried; the cheapest wins. Labels never overlap when any free spot exists; beyond
 * that the search avoids leaders running through labels or crossing, labels covering
 * `obstacles` or leaving `viewport`, and long leaders, in that order of weight.
 * Groups nearest the bottom of the screen claim their spots first. `previous` holds
 * last frame's spots.
 */
export function layoutCallouts(
  callouts: readonly Callout[],
  obstacles: readonly Rect[],
  viewport: { readonly width: number; readonly height: number },
  previous: ReadonlyMap<string, string>,
): CalloutPlacement[] {
  const placements: CalloutPlacement[] = Array.from({ length: callouts.length })
  const labels: Rect[] = []
  const leaders: [Point, Point][] = []
  const screen: Rect = { left: 0, top: 0, right: viewport.width, bottom: viewport.height }

  const scoreOf = (member: Callout, { elbow, end, label }: Placed): number => {
    const area = Math.max(member.width * member.height, 1)
    const spaced = inflate(label, GAP)
    const segments: [Point, Point][] = [
      [member.anchor, elbow],
      [elbow, end],
    ]
    let score =
      (Math.hypot(elbow[0] - member.anchor[0], elbow[1] - member.anchor[1]) + RUN) *
      PER_PIXEL_LEADER
    for (const other of labels) {
      score += (overlapArea(spaced, other) / area) * LABEL_OVERLAP
      for (const [a, b] of segments) if (segmentHitsRect(a, b, other)) score += LEADER_THROUGH_LABEL
    }
    for (const [c, d] of leaders) {
      if (segmentHitsRect(c, d, label)) score += LEADER_THROUGH_LABEL
      for (const [a, b] of segments) if (segmentsCross(a, b, c, d)) score += LEADER_CROSSING
    }
    for (const obstacle of obstacles) {
      score += (overlapArea(label, obstacle) / area) * OBSTACLE_OVERLAP
    }
    return score + (1 - overlapArea(label, screen) / area) * OFFSCREEN
  }

  type Best = { score: number; spot: string; placed: Placed[] }
  const bestLine = (members: readonly Callout[], side: CalloutSide): Best => {
    if (members.length === 0) return { score: 0, spot: "", placed: [] }
    let best: Best | null = null
    for (const { mode, dy, cost } of SIDES[side].row ? ROW_MODES : MODES) {
      for (const step of STEPS) {
        const spot = `${side}:${mode}:${step}`
        const placed = line(members, side, dy, step)
        let score = 0
        for (const [i, member] of members.entries()) {
          score += cost + SIDES[side].cost + scoreOf(member, placed[i]!)
          if (previous.get(member.key) === spot) score -= KEEP_SPOT
        }
        if (!best || score < best.score) best = { score, spot, placed }
      }
    }
    return best!
  }

  for (const group of groupsOf(callouts)) {
    let best: {
      score: number
      order: number[]
      split: number
      sides: readonly [CalloutSide, CalloutSide]
      parts: [Best, Best]
    } | null = null
    for (const sides of PAIRS) {
      const axis = SIDES[sides[0]].row ? 1 : 0
      const order = group.toSorted((a, b) => callouts[a]!.anchor[axis] - callouts[b]!.anchor[axis])
      const members = order.map((i) => callouts[i]!)
      for (let split = 0; split <= members.length; split++) {
        const parts: [Best, Best] = [
          bestLine(members.slice(0, split), sides[0]),
          bestLine(members.slice(split), sides[1]),
        ]
        const score = parts[0].score + parts[1].score
        if (!best || score < best.score) best = { score, order, split, sides, parts }
      }
    }
    const { order, split, sides, parts } = best!
    for (const [k, i] of order.entries()) {
      const part = k < split ? 0 : 1
      const placed = parts[part].placed[part === 0 ? k : k - split]!
      placements[i] = { side: sides[part], spot: parts[part].spot, ...placed }
      labels.push(placed.label)
      leaders.push([callouts[i]!.anchor, placed.elbow], [placed.elbow, placed.end])
    }
  }
  return placements
}

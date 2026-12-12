import { describe, expect, test } from "vite-plus/test"

import {
  type Callout,
  type CalloutPlacement,
  layoutCallouts,
  type Rect,
  segmentsCross,
} from "./callout-layout"

const VIEWPORT = { width: 800, height: 600 }
const NONE = new Map()

const callout = (key: string, x: number, y: number, width = 90): Callout => ({
  key,
  anchor: [x, y],
  width,
  height: 18,
})

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

function expectUncrossed(callouts: readonly Callout[], placements: readonly CalloutPlacement[]) {
  for (const [i, p] of placements.entries()) {
    for (const q of placements.slice(i + 1)) expect(overlaps(p.label, q.label)).toBe(false)
  }
  const leaders = placements.flatMap((p, k) => [
    [callouts[k]!.anchor, p.elbow] as const,
    [p.elbow, p.end] as const,
  ])
  for (const [i, [a, b]] of leaders.entries()) {
    for (const [c, d] of leaders.slice(i + 1)) expect(segmentsCross(a, b, c, d)).toBe(false)
  }
}

/** Labels of one group on one side line up on the edge facing their anchors. */
function expectAligned(placements: readonly CalloutPlacement[]) {
  const edge = { right: "left", left: "right", top: "bottom", bottom: "top" } as const
  for (const side of ["right", "left", "top", "bottom"] as const) {
    const line = placements.filter((p) => p.side === side).map((p) => p.label[edge[side]])
    expect(new Set(line.map((v) => v.toFixed(6))).size).toBeLessThanOrEqual(1)
  }
}

describe("layoutCallouts", () => {
  test("a lone label goes up and to the right", () => {
    const [placement] = layoutCallouts([callout("a", 400, 300)], [], VIEWPORT, NONE)

    expect(placement!.side).toBe("right")
    expect(placement!.label.left).toBeGreaterThan(400)
    expect(placement!.label.bottom).toBeLessThan(300)
  })

  // Blocks in a row seen from far away put their anchors on almost one point; an
  // earlier stacking swapped labels there forever and froze the page.
  test("labels piled on one spot spread out without overlapping", () => {
    const callouts = [5.77, 3.53, 5.94, 11.11, 2.76, 1.4].map((dx, i) =>
      callout(String(i), 400 + dx, 300 - i * 1e-11),
    )

    const labels = layoutCallouts(callouts, [], VIEWPORT, NONE).map((p) => p.label)

    for (const [i, a] of labels.entries()) {
      for (const b of labels.slice(i + 1)) expect(overlaps(a, b)).toBe(false)
    }
  })

  test("a label near the right edge moves to another side, inside the view", () => {
    const [placement] = layoutCallouts([callout("a", 780, 300)], [], VIEWPORT, NONE)

    expect(placement!.side).not.toBe("right")
    expect(placement!.label.right).toBeLessThanOrEqual(800)
  })

  test("a label keeps last frame's spot while it still fits", () => {
    const [placement] = layoutCallouts(
      [callout("a", 400, 300)],
      [],
      VIEWPORT,
      new Map([["a", "right:up:36"]]),
    )

    expect(placement!.spot).toBe("right:up:36")
  })

  // Five note blocks in a row and a lever below them: labels used to pile on one side,
  // the lever's label wedged into the middle of the column.
  test("a row of blocks and one below get aligned, ordered, uncrossed labels", () => {
    const callouts = [
      ...[0, 1, 2, 3, 4].map((i) => callout(`note${i}`, 300 + i * 36, 300 + i * 2, 110)),
      callout("switch", 290, 390, 70),
    ]

    const placements = layoutCallouts(callouts, [], VIEWPORT, NONE)

    expectUncrossed(callouts, placements)
    const notes = placements.slice(0, 5)
    expectAligned(notes)
    expect(new Set(notes.map((p) => p.side)).size).toBeGreaterThan(1)
  })

  test("a label steps off a box it would cover", () => {
    const box: Rect = { left: 400, top: 150, right: 560, bottom: 300 }

    const [placement] = layoutCallouts([callout("a", 400, 300)], [box], VIEWPORT, NONE)

    expect(overlaps(placement!.label, box)).toBe(false)
  })
})

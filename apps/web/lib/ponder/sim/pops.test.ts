import { expect, test } from "vite-plus/test"

import type { Hint } from "./hints"
import { spawn, type Pops } from "./pops"

const hint: Hint = {
  kind: "ncTarget",
  pos: [0, 0, 3],
  detail: null,
  effective: true,
  start: 4,
}
const hints = [hint]

const step = (position: number, previous: number): Pops =>
  spawn(
    { items: [] },
    { hints, from: position, position: previous, previous },
    { hints, from: position, position },
    0,
  )

test("pops a hint on the step a forward move crosses", () => {
  expect(step(4, 3).items.map((pop) => pop.hint)).toEqual([hint])
})

test("pops nothing when the move jumps over the step", () => {
  expect(step(6, 3).items).toEqual([])
})

test("pops nothing when seeking backwards", () => {
  expect(step(2, 9).items).toEqual([])
})

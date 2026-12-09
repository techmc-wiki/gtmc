import type { DoorHalf, Pos } from "@gtmc/microtiming/wire"
import { type CameraView, computeCamera, type PonderScene } from "@gtmc/ponder"

import type { NodeAction } from "./graph"

/** CSS-pixel size of the canvas the scene is rendered into. */
export interface PickViewport {
  readonly width: number
  readonly height: number
}

/** One clickable action, plus the door half the click landed on. */
export interface PickHit {
  readonly action: NodeAction
  readonly half: DoorHalf
}

/** A matrix entry or direction component at or below this magnitude counts as zero. */
const EPSILON = 1e-9

export interface HitBox {
  readonly action: NodeAction
  readonly half: DoorHalf
  readonly min: Pos
}

/**
 * Unit boxes an action occupies. A door without a declared half is opened from
 * either of its two cells; every other action occupies a single cell.
 */
export function boxesOf(action: NodeAction, boundsMin: Pos): HitBox[] {
  const base: Pos = [
    action.at[0] - boundsMin[0],
    action.at[1] - boundsMin[1],
    action.at[2] - boundsMin[2],
  ]
  if (action.type !== "door") return [{ action, half: "lower", min: base }]

  const upper: Pos = [base[0], base[1] + 1, base[2]]
  switch (action.half) {
    case "lower":
      return [{ action, half: "lower", min: base }]
    case "upper":
      return [{ action, half: "upper", min: upper }]
    default:
      return [
        { action, half: "lower", min: base },
        { action, half: "upper", min: upper },
      ]
  }
}

/** Slab test for a unit box; returns the entry distance along the ray, or `null`. */
function intersectBox(origin: Pos, direction: Pos, min: Pos): number | null {
  let near = 0
  let far = Infinity

  for (let axis = 0; axis < 3; axis += 1) {
    const position = origin[axis]
    const delta = direction[axis]
    const lower = min[axis]
    const upper = lower + 1

    if (Math.abs(delta) < EPSILON) {
      if (position < lower || position > upper) return null
      continue
    }

    let enter = (lower - position) / delta
    let exit = (upper - position) / delta
    if (enter > exit) {
      const swap = enter
      enter = exit
      exit = swap
    }

    if (enter > near) near = enter
    if (exit < far) far = exit
    if (near > far) return null
  }

  return near
}

/**
 * Casts the view ray through one canvas pixel and returns the nearest declared
 * action it hits, or `null` for empty space.
 *
 * The ray matches the orthographic camera the renderer uses. Its origin is
 * placed just in front of the nearest candidate, because screen depth grows
 * toward the viewer and the ray has to sweep away from it through the boxes.
 */
export function pickAction(
  scene: PonderScene,
  viewport: PickViewport,
  x: number,
  y: number,
  actions: readonly NodeAction[],
  boundsMin: Pos,
  view: CameraView,
): PickHit | null {
  if (actions.length === 0) return null

  const camera = computeCamera(scene, viewport.width, viewport.height, 1, view)
  const m = camera.screen

  // The screen matrix is column-major: columns 0..2 are the linear part and
  // m[12..14] is the translation. Solve it for the point that projects to the
  // pixel at depth zero, then walk along the view direction from there.
  const m0 = m[0]
  const m1 = m[1]
  const m2 = m[2]
  const m4 = m[4]
  const m5 = m[5]
  const m6 = m[6]
  const m8 = m[8]
  const m9 = m[9]
  const m10 = m[10]

  const det = m0 * (m5 * m10 - m6 * m9) - m4 * (m1 * m10 - m2 * m9) + m8 * (m1 * m6 - m2 * m5)
  if (!Number.isFinite(det) || Math.abs(det) < EPSILON) return null

  const pixelX = x - m[12]
  const pixelY = y - m[13]
  const pixelZ = -m[14]

  const inverse = [
    (m5 * m10 - m6 * m9) / det,
    (m8 * m6 - m4 * m10) / det,
    (m4 * m9 - m8 * m5) / det,
    (m9 * m2 - m10 * m1) / det,
    (m10 * m0 - m8 * m2) / det,
    (m8 * m1 - m9 * m0) / det,
    (m1 * m6 - m2 * m5) / det,
    (m2 * m4 - m0 * m6) / det,
    (m0 * m5 - m1 * m4) / det,
  ]

  const anchor: Pos = [
    inverse[0] * pixelX + inverse[1] * pixelY + inverse[2] * pixelZ,
    inverse[3] * pixelX + inverse[4] * pixelY + inverse[5] * pixelZ,
    inverse[6] * pixelX + inverse[7] * pixelY + inverse[8] * pixelZ,
  ]

  const boxes = actions.flatMap((action) => boxesOf(action, boundsMin))
  const dx = camera.viewDir[0]
  const dy = camera.viewDir[1]
  const dz = camera.viewDir[2]

  // Furthest candidate corner along the view direction; the ray starts one
  // block in front of it so every box lies ahead of the origin.
  let front = -Infinity
  for (const box of boxes) {
    const min = box.min
    const reach =
      dx * (min[0] + (dx >= 0 ? 1 : 0)) +
      dy * (min[1] + (dy >= 0 ? 1 : 0)) +
      dz * (min[2] + (dz >= 0 ? 1 : 0))
    if (reach > front) front = reach
  }

  const shift = front - (dx * anchor[0] + dy * anchor[1] + dz * anchor[2]) + 1
  const origin: Pos = [anchor[0] + dx * shift, anchor[1] + dy * shift, anchor[2] + dz * shift]
  const direction: Pos = [-dx, -dy, -dz]

  let nearest: PickHit | null = null
  let nearestDistance = Infinity
  for (const box of boxes) {
    const distance = intersectBox(origin, direction, box.min)
    if (distance !== null && distance < nearestDistance) {
      nearestDistance = distance
      nearest = { action: box.action, half: box.half }
    }
  }

  return nearest
}

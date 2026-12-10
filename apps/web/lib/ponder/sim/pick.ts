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
function intersectBox(
  origin: readonly number[],
  direction: readonly number[],
  min: Pos,
): number | null {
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

  const { origin, direction } = computeCamera(
    scene,
    viewport.width,
    viewport.height,
    1,
    view,
  ).rayThrough(x, y)

  let nearest: PickHit | null = null
  let nearestDistance = Infinity
  for (const action of actions) {
    for (const box of boxesOf(action, boundsMin)) {
      const distance = intersectBox(origin, direction, box.min)
      if (distance !== null && distance < nearestDistance) {
        nearestDistance = distance
        nearest = { action: box.action, half: box.half }
      }
    }
  }

  return nearest
}

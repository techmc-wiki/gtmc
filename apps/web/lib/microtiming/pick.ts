import type { ActionType, Change, DoorHalf, Pos } from "@gtmc/microtiming/wire"
import { type CameraView, computeCamera, type PonderScene } from "@gtmc/ponder"

import type { PonderPlayer } from "@/lib/ponder/render/player"

export interface PickableAction {
  readonly action: string
  /** The clicked block; for a door, its lower half. */
  readonly at: Pos
  readonly type?: ActionType
  readonly half?: DoorHalf
}

/** CSS-pixel size of the canvas the scene is rendered into. */
export interface PickViewport {
  readonly width: number
  readonly height: number
}

/** One clickable action, plus the door half the click landed on. */
export interface PickHit<A extends PickableAction> {
  readonly action: A
  readonly half: DoorHalf
}

/** A matrix entry or direction component at or below this magnitude counts as zero. */
const EPSILON = 1e-9

export interface HitBox<A extends PickableAction> {
  readonly action: A
  readonly half: DoorHalf
  readonly min: Pos
}

/** The lower half of the door at `at`. A file may declare a door at either half. */
export function lowerHalfOf(cells: readonly Change[], at: Pos): Pos {
  const [x, y, z] = at
  const cell = cells.find(({ pos }) => pos[0] === x && pos[1] === y && pos[2] === z)
  return cell?.state?.includes("half=upper") ? [x, y - 1, z] : at
}

/**
 * Unit boxes an action occupies. A door without a declared half is opened from
 * either of its two cells; every other action occupies a single cell.
 */
export function boxesOf<A extends PickableAction>(action: A, boundsMin: Pos): HitBox<A>[] {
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
export function pickAction<A extends PickableAction>(
  scene: PonderScene,
  viewport: PickViewport,
  x: number,
  y: number,
  actions: readonly A[],
  boundsMin: Pos,
  view: CameraView,
): PickHit<A> | null {
  if (actions.length === 0) return null

  const { origin, direction } = computeCamera(
    scene,
    viewport.width,
    viewport.height,
    1,
    view,
  ).rayThrough(x, y)

  let nearest: PickHit<A> | null = null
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

export function attachActionPicking<A extends PickableAction>(
  canvas: HTMLCanvasElement,
  player: PonderPlayer,
  actions: readonly A[],
  boundsMin: Pos,
  onAction: (action: A, half: DoorHalf) => void,
): () => void {
  const hitAt = (event: MouseEvent) => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return pickAction(
      player.getScene(),
      { width: rect.width, height: rect.height },
      event.clientX - rect.left,
      event.clientY - rect.top,
      actions,
      boundsMin,
      player.getSnapshot().view,
    )
  }
  const onClick = (event: MouseEvent) => {
    const hit = hitAt(event)
    if (hit) onAction(hit.action, hit.half)
  }
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" || event.buttons !== 0) return
    canvas.style.cursor = hitAt(event) ? "pointer" : ""
  }
  canvas.addEventListener("click", onClick)
  canvas.addEventListener("pointermove", onMove)
  return () => {
    canvas.removeEventListener("click", onClick)
    canvas.removeEventListener("pointermove", onMove)
    canvas.style.cursor = ""
  }
}

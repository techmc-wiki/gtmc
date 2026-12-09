import type { CameraView } from "@gtmc/ponder"

import type { PonderPlayer } from "./player"

/** Degrees per canvas height dragged, matching the Litematica viewer's full turn per height. */
const ROTATE_PER_HEIGHT = 360
const TOUCH_ROTATE_SPEED = 0.4
const TAP_SLOP_PX = 10
/** Seconds for the view to close ~63% of the way to the goal, as in the Litematica viewer. */
const DAMPING_TIME_CONSTANT = 0.12
/** Below this gap, in degrees or CSS pixels, the view snaps onto the goal. */
const SETTLE_EPSILON = 0.01

interface Drag {
  mode: "rotate" | "pan" | "touch" | "idle"
  startX: number
  startY: number
  x: number
  y: number
  moved: boolean
}

export interface ViewGestures {
  /** Whether wheel zoom and touch gestures reach the camera. Mouse/pen drags always do. */
  setActive(active: boolean): void
  dispose(): void
}

/** `view` zoomed by `factor` about a point `(cx, cy)` from the canvas centre, then panned. */
function zoomed(
  view: CameraView,
  cx: number,
  cy: number,
  factor: number,
  dx: number,
  dy: number,
): CameraView {
  const zoom = Math.min(8, Math.max(0.25, view.zoom * factor))
  const ratio = zoom / view.zoom
  return {
    ...view,
    zoom,
    panX: cx - (cx - view.panX) * ratio + dx,
    panY: cy - (cy - view.panY) * ratio + dy,
  }
}

/**
 * Orbit, pan and zoom for a Ponder canvas.
 *
 * Drags move a goal view and a frame loop damps the player's view toward it;
 * zoom applies at once. A view set by anyone else (the reset button, a scene
 * change) drops the goal, so damping never pulls the camera back.
 */
export function attachViewGestures(canvas: HTMLCanvasElement, player: PonderPlayer): ViewGestures {
  const listeners = new AbortController()
  const { signal } = listeners
  const touchAction = canvas.style.touchAction
  const pointers = new Map<number, Drag>()
  const fingers = new Set<Drag>()
  let active = false
  let suppressClick = false
  let goal: CameraView | null = null
  /** The view this loop last handed the player; any other view means someone else moved it. */
  let placed: CameraView | null = null
  let frame = 0
  let last = 0
  canvas.style.touchAction = "manipulation"

  const place = (view: CameraView) => {
    placed = view
    player.setView(view)
  }

  const step = (now: number) => {
    frame = 0
    const view = player.getSnapshot().view
    if (!goal || view !== placed) {
      goal = null
      return
    }
    const dt = last === 0 ? 1 / 60 : Math.min((now - last) / 1000, 0.1)
    last = now
    const k = 1 - Math.exp(-dt / DAMPING_TIME_CONSTANT)
    const next: CameraView = {
      ...goal,
      yaw: view.yaw + (goal.yaw - view.yaw) * k,
      pitch: view.pitch + (goal.pitch - view.pitch) * k,
      panX: view.panX + (goal.panX - view.panX) * k,
      panY: view.panY + (goal.panY - view.panY) * k,
    }
    const settled =
      Math.abs(goal.yaw - next.yaw) < SETTLE_EPSILON &&
      Math.abs(goal.pitch - next.pitch) < SETTLE_EPSILON &&
      Math.abs(goal.panX - next.panX) < SETTLE_EPSILON &&
      Math.abs(goal.panY - next.panY) < SETTLE_EPSILON
    if (settled) {
      place(goal)
      goal = null
      return
    }
    place(next)
    frame = requestAnimationFrame(step)
  }

  /** The goal a drag edits: the running one, or the current view when the camera is at rest. */
  const editGoal = (): CameraView => {
    const view = player.getSnapshot().view
    if (!goal || view !== placed) {
      goal = view
      placed = view
    }
    return goal
  }

  const animate = (next: CameraView) => {
    goal = next
    if (frame !== 0) return
    last = 0
    frame = requestAnimationFrame(step)
  }

  const rotate = (dx: number, dy: number, speed: number) => {
    const target = editGoal()
    const degrees = (ROTATE_PER_HEIGHT / Math.max(canvas.clientHeight, 1)) * speed
    const authored = player.getScene().xRotation.get(1)
    const pitch = Math.min(90 - authored, Math.max(-90 - authored, target.pitch - dy * degrees))
    if (dx !== 0 || pitch !== target.pitch) {
      animate({ ...target, yaw: target.yaw + dx * degrees, pitch })
    }
  }

  // Zoom reads as an immediate response, unlike the damped orbit and pan.
  const zoomAt = (x: number, y: number, factor: number, dx = 0, dy = 0) => {
    const view = player.getSnapshot().view
    if (Math.min(8, Math.max(0.25, view.zoom * factor)) === view.zoom && dx === 0 && dy === 0) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const cx = x - rect.left - rect.width / 2
    const cy = y - rect.top - rect.height / 2
    const moving = goal !== null && view === placed
    place(zoomed(view, cx, cy, factor, dx, dy))
    if (moving && goal) goal = zoomed(goal, cx, cy, factor, dx, dy)
  }

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      suppressClick = false
      const { clientX: x, clientY: y, pointerId } = event
      let mode: Drag["mode"]
      if (event.pointerType === "touch") mode = active ? "touch" : "idle"
      else if (event.button === 2 || (event.button === 0 && event.shiftKey)) mode = "pan"
      else if (event.button === 0) mode = "rotate"
      else return
      const drag: Drag = { mode, startX: x, startY: y, x, y, moved: false }
      pointers.set(pointerId, drag)
      if (mode === "touch") fingers.add(drag)
      if (mode !== "idle") canvas.setPointerCapture(pointerId)
    },
    { signal },
  )

  canvas.addEventListener(
    "pointermove",
    (event) => {
      const drag = pointers.get(event.pointerId)
      if (!drag) return
      const { clientX: x, clientY: y } = event
      const dx = x - drag.x
      const dy = y - drag.y
      drag.x = x
      drag.y = y
      drag.moved ||= Math.hypot(x - drag.startX, y - drag.startY) > TAP_SLOP_PX
      if (dx === 0 && dy === 0) return

      if (drag.mode === "rotate") rotate(dx, dy, 1)
      else if (drag.mode === "pan") {
        const target = editGoal()
        animate({ ...target, panX: target.panX + dx, panY: target.panY + dy })
      } else if (fingers.has(drag)) {
        if (fingers.size === 1) rotate(dx, dy, TOUCH_ROTATE_SPEED)
        else if (fingers.size === 2) {
          for (const other of fingers) {
            if (other === drag) continue
            const previousX = x - dx
            const previousY = y - dy
            const distance = Math.hypot(previousX - other.x, previousY - other.y)
            const factor = distance > 0 ? Math.hypot(x - other.x, y - other.y) / distance : 1
            zoomAt((previousX + other.x) / 2, (previousY + other.y) / 2, factor, dx / 2, dy / 2)
          }
        }
      }
    },
    { signal },
  )

  const endDrag = (event: PointerEvent) => {
    const drag = pointers.get(event.pointerId)
    if (!drag) return
    pointers.delete(event.pointerId)
    fingers.delete(drag)
    if (event.type !== "pointerup") return
    suppressClick ||=
      drag.moved ||
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > TAP_SLOP_PX
  }
  canvas.addEventListener("pointerup", endDrag, { signal })
  canvas.addEventListener("pointercancel", endDrag, { signal })
  canvas.addEventListener("lostpointercapture", endDrag, { signal })
  canvas.addEventListener(
    "click",
    (event) => {
      if (!suppressClick) return
      suppressClick = false
      event.stopImmediatePropagation()
    },
    { capture: true, signal },
  )
  canvas.addEventListener("contextmenu", (event) => event.preventDefault(), { signal })
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!active) return
      event.preventDefault()
      zoomAt(event.clientX, event.clientY, 0.95 ** (event.deltaY / 100))
    },
    { passive: false, signal },
  )

  return {
    setActive(next) {
      active = next
      canvas.style.touchAction = active ? "none" : "manipulation"
      if (!active) fingers.clear()
    },
    dispose() {
      listeners.abort()
      if (frame !== 0) cancelAnimationFrame(frame)
      for (const id of pointers.keys()) {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      }
      canvas.style.touchAction = touchAction
    },
  }
}

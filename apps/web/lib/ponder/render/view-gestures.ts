import type { PonderPlayer } from "./player"

const ROTATE_SPEED = 0.25
const TOUCH_ROTATE_SPEED = 0.4
const TAP_SLOP_PX = 10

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

export function attachViewGestures(canvas: HTMLCanvasElement, player: PonderPlayer): ViewGestures {
  const listeners = new AbortController()
  const { signal } = listeners
  const touchAction = canvas.style.touchAction
  const pointers = new Map<number, Drag>()
  const fingers = new Set<Drag>()
  let active = false
  let suppressClick = false
  canvas.style.touchAction = "manipulation"

  const rotate = (dx: number, dy: number, speed: number) => {
    const view = player.getSnapshot().view
    const authored = player.getScene().xRotation.get(1)
    const pitch = Math.min(90 - authored, Math.max(-90 - authored, view.pitch - dy * speed))
    if (dx !== 0 || pitch !== view.pitch) {
      player.setView({ ...view, yaw: view.yaw + dx * speed, pitch })
    }
  }

  const zoomAt = (x: number, y: number, factor: number, dx = 0, dy = 0) => {
    const view = player.getSnapshot().view
    const zoom = Math.min(8, Math.max(0.25, view.zoom * factor))
    if (zoom === view.zoom && dx === 0 && dy === 0) return
    const rect = canvas.getBoundingClientRect()
    const cx = x - rect.left - rect.width / 2
    const cy = y - rect.top - rect.height / 2
    const ratio = zoom / view.zoom
    player.setView({
      ...view,
      zoom,
      panX: cx - (cx - view.panX) * ratio + dx,
      panY: cy - (cy - view.panY) * ratio + dy,
    })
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

      if (drag.mode === "rotate") rotate(dx, dy, ROTATE_SPEED)
      else if (drag.mode === "pan") {
        const view = player.getSnapshot().view
        player.setView({ ...view, panX: view.panX + dx, panY: view.panY + dy })
      } else if (fingers.has(drag)) {
        if (fingers.size === 1) rotate(dx, dy, ROTATE_SPEED * TOUCH_ROTATE_SPEED)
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
      for (const id of pointers.keys()) {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      }
      canvas.style.touchAction = touchAction
    },
  }
}

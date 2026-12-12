import { computeCamera, type CameraView } from "@gtmc/ponder"

import type { PonderPlayer } from "./player"

/** Blocks per second, Minecraft's creative and spectator flying speed. */
const FLY_SPEED = 10.92
/** Degrees per locked-mouse pixel, matching the Litematica viewer's fly mode. */
const LOOK_DEGREES = 0.002 * (180 / Math.PI)
const PITCH_LIMIT = 89.9
const KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ShiftLeft", "ShiftRight"])
const swallow = (event: Event) => event.stopImmediatePropagation()

export interface FreeCamera {
  dispose(): void
}

/**
 * Minecraft spectator flight for a perspective scene: click the canvas to lock the
 * mouse, which then looks around; WASD fly level, Space rises, Shift sinks; Esc
 * unlocks. Starts at the orbit camera's eye; `dispose` puts the orbit view back.
 *
 * Takes the canvas's clicks and drags while attached, so the orbit gestures and
 * block picking stay idle.
 */
export function attachFreeCamera(canvas: HTMLCanvasElement, player: PonderPlayer): FreeCamera {
  const listeners = new AbortController()
  const { signal } = listeners
  const doc = canvas.ownerDocument
  const orbit = player.getSnapshot().view
  const scene = () => player.getScene()
  const start = computeCamera(scene(), canvas.clientWidth || 1, canvas.clientHeight || 1, 1, orbit)
  let view: CameraView = {
    ...orbit,
    panX: 0,
    panY: 0,
    eye: start.rayThrough(canvas.clientWidth / 2 + orbit.panX, canvas.clientHeight / 2 + orbit.panY)
      .origin,
  }
  player.setView(view)

  const keys = new Set<string>()
  let frame = 0
  let last = 0
  const locked = () => doc.pointerLockElement === canvas

  const fly = (now: number) => {
    frame = 0
    const dt = last === 0 ? 0 : Math.min((now - last) / 1000, 0.1)
    last = now
    const forward = Number(keys.has("KeyW")) - Number(keys.has("KeyS"))
    const right = Number(keys.has("KeyD")) - Number(keys.has("KeyA"))
    const up = Number(keys.has("Space")) - Number(keys.has("ShiftLeft") || keys.has("ShiftRight"))
    if (forward === 0 && right === 0 && up === 0) return
    // `camRight` is level; the level forward is the right vector turned a quarter about world up.
    const { camRight } = computeCamera(scene(), 1, 1, 1, view)
    const step = FLY_SPEED * dt
    const [x, y, z] = view.eye!
    view = {
      ...view,
      eye: [
        x + (camRight[0] * right + camRight[2] * forward) * step,
        y + up * step,
        z + (camRight[2] * right - camRight[0] * forward) * step,
      ],
    }
    player.setView(view)
    frame = requestAnimationFrame(fly)
  }

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      swallow(event)
      if (event.button === 0 && !locked()) {
        const result: unknown = canvas.requestPointerLock()
        if (result instanceof Promise) void result.catch(() => {})
      }
    },
    { capture: true, signal },
  )
  canvas.addEventListener("click", swallow, { capture: true, signal })
  canvas.addEventListener("wheel", swallow, { capture: true, passive: true, signal })
  doc.addEventListener(
    "mousemove",
    (event) => {
      if (!locked()) return
      const authored = scene().xRotation.get(1)
      view = {
        ...view,
        yaw: view.yaw + event.movementX * LOOK_DEGREES,
        pitch: Math.min(
          PITCH_LIMIT - authored,
          Math.max(-PITCH_LIMIT - authored, view.pitch - event.movementY * LOOK_DEGREES),
        ),
      }
      player.setView(view)
    },
    { signal },
  )
  doc.addEventListener(
    "keydown",
    (event) => {
      if (!locked() || !KEYS.has(event.code)) return
      event.preventDefault()
      keys.add(event.code)
      if (frame === 0) {
        last = 0
        frame = requestAnimationFrame(fly)
      }
    },
    { signal },
  )
  doc.addEventListener("keyup", (event) => keys.delete(event.code), { signal })
  doc.addEventListener(
    "pointerlockchange",
    () => {
      if (!locked()) keys.clear()
    },
    { signal },
  )

  return {
    dispose() {
      listeners.abort()
      if (frame !== 0) cancelAnimationFrame(frame)
      if (locked()) doc.exitPointerLock()
      player.setView(orbit)
    },
  }
}

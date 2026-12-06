import * as THREE from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js"

import type { Vec3 } from "./viewer-geometry"

const FLY_SPEED = 16
const SPRINT_MULTIPLIER = 2.4
/** A finger sweeps a phone canvas in far fewer pixels than a mouse; the stock speed overshoots. */
const TOUCH_ROTATE_SPEED = 0.4

export interface ViewControlsEvents {
  /** The camera moved; the next frame must render. */
  onChange: () => void
  onLockChange: (locked: boolean) => void
}

/**
 * Orbit and first-person camera control for one viewer canvas.
 *
 * Every camera change, including ones OrbitControls applies inside its own
 * wheel and pointer handlers, is reported through `onChange`; render loops
 * must not infer movement from `update()` return values.
 *
 * Wheel zoom starts disabled so the page scrolls past an inactive viewer.
 */
export class ViewControls {
  readonly orbit: OrbitControls
  private readonly fly: PointerLockControls
  private readonly keys = new Set<string>()
  private flyEnabled = false
  private interactionEnabled = true
  private readonly forward = new THREE.Vector3()

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
    private readonly events: ViewControlsEvents,
  ) {
    this.orbit = new OrbitControls(camera, element)
    this.orbit.enableDamping = true
    this.orbit.enableZoom = false
    this.orbit.addEventListener("change", events.onChange)

    this.fly = new PointerLockControls(camera, element)
    this.fly.addEventListener("change", events.onChange)
    this.fly.addEventListener("lock", this.handleLock)
    this.fly.addEventListener("unlock", this.handleUnlock)

    const doc = element.ownerDocument
    doc.addEventListener("keydown", this.handleKeyDown)
    doc.addEventListener("keyup", this.handleKeyUp)
  }

  get isLocked(): boolean {
    return this.fly.isLocked
  }

  setWheelZoom(enabled: boolean) {
    this.orbit.enableZoom = enabled
  }

  /**
   * Call from a capture-phase pointerdown listener, before OrbitControls sees the event.
   * Touch rotates slower, and `enabled: false` leaves the whole gesture to the page.
   */
  beginGesture(pointerType: string, enabled: boolean) {
    this.orbit.rotateSpeed = pointerType === "touch" ? TOUCH_ROTATE_SPEED : 1
    this.interactionEnabled = enabled
    this.orbit.enabled = enabled && !this.flyEnabled
  }

  /** Switch between orbiting and first-person flight. Leaving flight re-anchors the orbit pivot ahead of the camera. */
  setFlyEnabled(enabled: boolean) {
    if (this.flyEnabled === enabled) return
    this.flyEnabled = enabled
    this.keys.clear()
    this.orbit.enabled = this.interactionEnabled && !enabled
    if (enabled) return

    if (this.fly.isLocked) this.fly.unlock()
    const distance = this.camera.position.distanceTo(this.orbit.target)
    this.camera.getWorldDirection(this.forward)
    this.orbit.target.copy(this.camera.position).addScaledVector(this.forward, distance)
    this.orbit.update()
  }

  /** Must run inside a user gesture; browsers reject pointer lock right after an unlock. */
  requestLock() {
    if (!this.flyEnabled || this.fly.isLocked) return
    const result = this.element.requestPointerLock()
    // Older browsers return void; rejection is reported through `unlock` state.
    void result?.catch(() => {})
  }

  look(target: Vec3, position: Vec3, maxDistance: number) {
    this.orbit.target.set(...target)
    this.camera.position.set(...position)
    this.camera.lookAt(this.orbit.target)
    this.orbit.minDistance = 0.5
    this.orbit.maxDistance = maxDistance
    this.orbit.update()
    this.events.onChange()
  }

  update(deltaSeconds: number) {
    if (!this.flyEnabled) {
      this.orbit.update()
      return
    }
    if (!this.fly.isLocked || deltaSeconds <= 0) return

    const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? SPRINT_MULTIPLIER : 1
    const distance = FLY_SPEED * sprint * deltaSeconds
    const forward = axis(this.keys, "KeyW", "KeyS")
    const right = axis(this.keys, "KeyD", "KeyA")
    const up = axis(this.keys, "Space", "KeyC")
    if (forward === 0 && right === 0 && up === 0) return

    this.fly.moveForward(forward * distance)
    this.fly.moveRight(right * distance)
    this.camera.position.y += up * distance
    this.events.onChange()
  }

  dispose() {
    const doc = this.element.ownerDocument
    doc.removeEventListener("keydown", this.handleKeyDown)
    doc.removeEventListener("keyup", this.handleKeyUp)
    if (this.fly.isLocked) this.fly.unlock()
    this.fly.dispose()
    this.orbit.dispose()
  }

  private readonly handleLock = () => this.events.onLockChange(true)

  private readonly handleUnlock = () => {
    this.keys.clear()
    this.events.onLockChange(false)
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    if (!this.fly.isLocked) return
    if (event.code === "Space") event.preventDefault()
    this.keys.add(event.code)
  }

  private readonly handleKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }
}

function axis(keys: Set<string>, positive: string, negative: string): number {
  return (keys.has(positive) ? 1 : 0) - (keys.has(negative) ? 1 : 0)
}

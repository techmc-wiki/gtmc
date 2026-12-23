import type { Vec3 } from "@gtmc/schematic/geometry"
import {
  dolly,
  orbit,
  orbitRig,
  pan,
  perspective,
  rigPose,
  smoothRig,
  viewMatrices,
  type CameraMatrices,
  type Lens,
  type OrbitRig,
  type Pose,
  type RigLimits,
} from "vgpu/scene"

const FOV = 50
const NEAR = 0.05
const FAR = 2000
const FLY_SPEED = 16
const SPRINT_MULTIPLIER = 2.4
/** Pointer-lock look sensitivity, matching the reference pointer-lock controls. */
const LOOK_SPEED = 0.002
const DAMPING_TIME_CONSTANT = 0.12
/** One animation frame at 60 Hz, used when a caller reports a zero-length frame. */
const NOMINAL_FRAME = 1 / 60
const MIN_DISTANCE = 0.5
/** Wheel notch scale, matching the reference orbit controls. */
const ZOOM_STEP = 0.95
const MIN_PITCH = -Math.PI / 2 + 1e-3
const MAX_PITCH = Math.PI / 2 - 1e-3
const PITCH_LIMITS = { minPitch: MIN_PITCH, maxPitch: MAX_PITCH } satisfies RigLimits
/** A finger sweeps a phone canvas in far fewer pixels than a mouse; the stock speed overshoots. */
const TOUCH_ROTATE_SPEED = 0.4
/** The rig has settled once every component is this close; below it the frame is not worth redrawing. */
const SETTLE_EPSILON = 1e-5

export interface ViewControlsEvents {
  /** The camera moved; the next frame must render. */
  onChange: () => void
  onLockChange: (locked: boolean) => void
  /** The reader started moving the camera; the view is theirs until the next `look`. */
  onStart?: () => void
}

interface PointerState {
  x: number
  y: number
  lastX: number
  lastY: number
  type: string
  mode: "rotate" | "pan"
}

interface PinchState {
  x: number
  y: number
  distance: number
}

/**
 * Orbit and first-person camera control for one viewer canvas.
 *
 * Camera state is an `OrbitRig` pair: gestures move the goal rig and `update`
 * damps the current rig toward it, reporting every step through `onChange`.
 * Flight moves the camera off the rig; leaving flight re-anchors the pivot
 * ahead of the camera so orbiting resumes from where the reader stopped.
 *
 * Wheel zoom starts disabled so the page scrolls past an inactive viewer.
 */
export class ViewControls {
  private readonly current: OrbitRig
  private readonly goal: OrbitRig
  private readonly lens: Lens = { fov: FOV, near: NEAR, far: FAR }
  private readonly pose: Pose = {
    position: new Float32Array(3),
    quaternion: new Float32Array(4),
  }
  private readonly projection = new Float32Array(16)
  private readonly matrices: CameraMatrices = {
    view: new Float32Array(16),
    viewProjection: new Float32Array(16),
  }
  private readonly pointers = new Map<number, PointerState>()
  private readonly keys = new Set<string>()
  private readonly flyPosition = new Float32Array(3)
  private aspect = 1
  private maxDistance = Number.POSITIVE_INFINITY
  private wheelZoom = false
  private interactionEnabled = true
  private rotateSpeed = 1
  private flyEnabled = false
  private flyStartPending = false
  private gestureStartPending = false
  private lastPinch: PinchState | null = null

  /** Camera-space right axis, derived from the current view matrix. */
  readonly cameraRight = new Float32Array(3)
  /** Camera-space up axis, derived from the current view matrix. */
  readonly cameraUp = new Float32Array(3)
  /** Camera position in world space. */
  readonly position: Float32Array
  /** Orbit pivot in world space (rig target plus pan offset). */
  readonly target = new Float32Array(3)
  /** Clip-space transform from world space, for the renderer's camera uniform. */
  readonly viewProjection: Float32Array

  constructor(
    private readonly element: HTMLElement,
    private readonly events: ViewControlsEvents,
  ) {
    this.current = orbitRig({ distance: 1 })
    this.goal = orbitRig({ distance: 1 })
    this.position = this.pose.position
    this.viewProjection = this.matrices.viewProjection
    this.syncMatrices()

    const doc = element.ownerDocument
    element.addEventListener("pointerdown", this.handlePointerDown)
    element.addEventListener("wheel", this.handleWheel, { passive: false })
    element.addEventListener("contextmenu", this.handleContextMenu)
    doc.addEventListener("pointermove", this.handlePointerMove)
    doc.addEventListener("pointerup", this.handlePointerUp)
    doc.addEventListener("pointercancel", this.handlePointerUp)
    doc.addEventListener("mousemove", this.handleMouseMove)
    doc.addEventListener("pointerlockchange", this.handleLockChange)
    doc.addEventListener("keydown", this.handleKeyDown)
    doc.addEventListener("keyup", this.handleKeyUp)
  }

  get isLocked(): boolean {
    return this.element.ownerDocument.pointerLockElement === this.element
  }

  get azimuth(): number {
    return this.current.yaw
  }

  get elevation(): number {
    return this.current.pitch
  }

  get distance(): number {
    return this.current.distance
  }

  setAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) return
    this.aspect = aspect
    this.syncMatrices()
  }

  setWheelZoom(enabled: boolean): void {
    this.wheelZoom = enabled
  }

  /**
   * Call from a capture-phase pointerdown listener, before the control's own handler.
   * Touch rotates slower, and `enabled: false` leaves the whole gesture to the page.
   */
  beginGesture(pointerType: string, enabled: boolean): void {
    this.rotateSpeed = pointerType === "touch" ? TOUCH_ROTATE_SPEED : 1
    this.interactionEnabled = enabled
  }

  /** Switch between orbiting and first-person flight. Leaving flight re-anchors the orbit pivot ahead of the camera. */
  setFlyEnabled(enabled: boolean): void {
    if (this.flyEnabled === enabled) return
    if (enabled) {
      // Flight starts from wherever the orbit view left the camera.
      rigPose(this.current, this.pose)
      this.flyPosition.set(this.pose.position)
      this.flyEnabled = true
      this.flyStartPending = true
      this.keys.clear()
      this.pointers.clear()
      this.lastPinch = null
      this.gestureStartPending = false
      return
    }

    this.flyEnabled = false
    this.keys.clear()
    this.flyStartPending = false
    if (this.isLocked) this.element.ownerDocument.exitPointerLock?.()
    this.anchorAhead()
    this.syncMatrices()
    this.events.onChange()
  }

  /** Must run inside a user gesture; browsers reject pointer lock right after an unlock. */
  requestLock(): void {
    if (!this.flyEnabled || this.isLocked) return
    if (typeof this.element.requestPointerLock !== "function") return
    try {
      const result: unknown = this.element.requestPointerLock()
      if (result instanceof Promise) void result.catch(() => {})
    } catch {}
  }

  look(target: Vec3, position: Vec3, maxDistance: number): void {
    const dx = position[0] - target[0]
    const dy = position[1] - target[1]
    const dz = position[2] - target[2]
    const reach = Math.hypot(dx, dy, dz)
    const limit =
      Number.isFinite(maxDistance) && maxDistance > 0
        ? Math.max(maxDistance, MIN_DISTANCE)
        : Number.POSITIVE_INFINITY
    const distance = Math.min(Math.max(reach, MIN_DISTANCE), limit)
    const yaw = reach > 0 ? Math.atan2(dx, dz) : 0
    const pitch = reach > 0 ? Math.min(MAX_PITCH, Math.max(MIN_PITCH, Math.asin(dy / reach))) : 0

    this.maxDistance = limit
    this.lens.far = Math.max(FAR, distance * 20)
    this.setRig(this.current, target, distance, yaw, pitch)
    this.setRig(this.goal, target, distance, yaw, pitch)
    if (this.flyEnabled) {
      rigPose(this.current, this.pose)
      this.flyPosition.set(this.pose.position)
    }
    this.syncMatrices()
    this.events.onChange()
  }

  update(deltaSeconds: number): void {
    if (this.flyEnabled) {
      if (!this.isLocked || deltaSeconds <= 0) return
      this.moveFly(deltaSeconds)
      return
    }
    if (!rigMoved(this.current, this.goal)) return
    // A zero-length frame (a repeated timestamp or a stalled clock) still advances damping,
    // as the reference controls did; the animation loop otherwise supplies a real delta.
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : NOMINAL_FRAME
    smoothRig(this.current, this.goal, dt, {
      timeConstant: DAMPING_TIME_CONSTANT,
    })
    this.syncMatrices()
    this.events.onChange()
  }

  dispose(): void {
    const doc = this.element.ownerDocument
    this.element.removeEventListener("pointerdown", this.handlePointerDown)
    this.element.removeEventListener("wheel", this.handleWheel)
    this.element.removeEventListener("contextmenu", this.handleContextMenu)
    doc.removeEventListener("pointermove", this.handlePointerMove)
    doc.removeEventListener("pointerup", this.handlePointerUp)
    doc.removeEventListener("pointercancel", this.handlePointerUp)
    doc.removeEventListener("mousemove", this.handleMouseMove)
    doc.removeEventListener("pointerlockchange", this.handleLockChange)
    doc.removeEventListener("keydown", this.handleKeyDown)
    doc.removeEventListener("keyup", this.handleKeyUp)
    this.pointers.clear()
    this.keys.clear()
    this.lastPinch = null
    if (this.isLocked) doc.exitPointerLock?.()
  }

  private syncMatrices(): void {
    rigPose(this.current, this.pose)
    if (this.flyEnabled) this.pose.position.set(this.flyPosition)
    this.target[0] = this.current.target[0] + this.current.pan[0]
    this.target[1] = this.current.target[1] + this.current.pan[1]
    this.target[2] = this.current.target[2] + this.current.pan[2]
    perspective(this.lens, this.aspect, this.projection)
    viewMatrices(this.pose, this.projection, this.matrices)
    const view = this.matrices.view
    this.cameraRight[0] = view[0]
    this.cameraRight[1] = view[4]
    this.cameraRight[2] = view[8]
    this.cameraUp[0] = view[1]
    this.cameraUp[1] = view[5]
    this.cameraUp[2] = view[9]
  }

  private setRig(rig: OrbitRig, target: Vec3, distance: number, yaw: number, pitch: number): void {
    rig.target[0] = target[0]
    rig.target[1] = target[1]
    rig.target[2] = target[2]
    rig.pan.fill(0)
    rig.yaw = yaw
    rig.pitch = pitch
    rig.distance = distance
  }

  /** Put the orbit pivot ahead of the flying camera at its current distance. */
  private anchorAhead(): void {
    const distance = this.current.distance
    const cosPitch = Math.cos(this.current.pitch)
    const directionX = cosPitch * Math.sin(this.current.yaw)
    const directionY = Math.sin(this.current.pitch)
    const directionZ = cosPitch * Math.cos(this.current.yaw)
    const targetX = this.flyPosition[0] - directionX * distance
    const targetY = this.flyPosition[1] - directionY * distance
    const targetZ = this.flyPosition[2] - directionZ * distance
    this.setRig(
      this.current,
      [targetX, targetY, targetZ],
      distance,
      this.current.yaw,
      this.current.pitch,
    )
    this.setRig(
      this.goal,
      [targetX, targetY, targetZ],
      distance,
      this.current.yaw,
      this.current.pitch,
    )
  }

  private distanceLimits(): RigLimits {
    return { ...PITCH_LIMITS, minDistance: MIN_DISTANCE, maxDistance: this.maxDistance }
  }

  private worldPerPixel(): number {
    const height = this.element.clientHeight
    if (!(height > 0)) return 0
    return (2 * this.goal.distance * Math.tan((this.lens.fov * Math.PI) / 360)) / height
  }

  private pinchState(): PinchState | null {
    const touches: PointerState[] = []
    for (const pointer of this.pointers.values()) {
      if (pointer.type === "touch") touches.push(pointer)
      if (touches.length === 2) break
    }
    if (touches.length < 2) return null
    const [first, second] = touches
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      distance: Math.hypot(first.x - second.x, first.y - second.y),
    }
  }

  private startGesture(): void {
    if (!this.gestureStartPending) return
    this.gestureStartPending = false
    this.events.onStart?.()
  }

  private startFly(): void {
    if (!this.flyStartPending) return
    this.flyStartPending = false
    this.events.onStart?.()
  }

  private moveFly(deltaSeconds: number): void {
    const sprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? SPRINT_MULTIPLIER : 1
    const forward = axis(this.keys, "KeyW", "KeyS")
    const right = axis(this.keys, "KeyD", "KeyA")
    const up = axis(this.keys, "Space", "KeyC")
    if (forward === 0 && right === 0 && up === 0) return

    const step = FLY_SPEED * sprint * deltaSeconds
    const cosYaw = Math.cos(this.current.yaw)
    const sinYaw = Math.sin(this.current.yaw)
    const cosPitch = Math.cos(this.current.pitch)
    const sinPitch = Math.sin(this.current.pitch)
    // Forward is the camera's -Z, right is its +X; up is world up, as in the reference fly controls.
    this.flyPosition[0] += (-cosPitch * sinYaw * forward + cosYaw * right) * step
    this.flyPosition[1] += (-sinPitch * forward + up) * step
    this.flyPosition[2] += (-cosPitch * cosYaw * forward - sinYaw * right) * step
    this.syncMatrices()
    this.startFly()
    this.events.onChange()
  }

  private readonly handlePointerDown = (event: PointerEvent) => {
    if (!this.interactionEnabled || this.flyEnabled) return
    const type = event.pointerType || "mouse"
    const button = typeof event.button === "number" ? event.button : 0
    if (type === "mouse" && button !== 0 && button !== 2) return
    if (type === "mouse" && this.pointers.size > 0) return
    const mode: PointerState["mode"] = type === "mouse" && button === 2 ? "pan" : "rotate"
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      type,
      mode,
    })
    this.gestureStartPending = true
    this.lastPinch = this.pinchState()
    try {
      this.element.setPointerCapture(event.pointerId)
    } catch {}
  }

  private readonly handlePointerMove = (event: PointerEvent) => {
    if (!this.interactionEnabled || this.flyEnabled) return
    const pointer = this.pointers.get(event.pointerId)
    if (!pointer) return
    const x = event.clientX
    const y = event.clientY
    pointer.x = x
    pointer.y = y

    if (pointer.type === "touch") {
      if (this.pinchState()) {
        this.moveTouchPair()
        return
      }
    }

    const dx = x - pointer.lastX
    const dy = y - pointer.lastY
    pointer.lastX = x
    pointer.lastY = y
    if (dx === 0 && dy === 0) return

    if (pointer.mode === "pan") {
      const scale = this.worldPerPixel()
      pan(this.goal, -dx * scale, dy * scale)
    } else {
      const height = this.element.clientHeight || 1
      const yaw = ((2 * Math.PI * dx) / height) * this.rotateSpeed
      const pitch = ((2 * Math.PI * dy) / height) * this.rotateSpeed
      orbit(this.goal, -yaw, pitch, PITCH_LIMITS)
    }
    this.startGesture()
    this.events.onChange()
  }

  private moveTouchPair(): void {
    const next = this.pinchState()
    if (!next) return
    const previous = this.lastPinch
    this.lastPinch = next
    if (!previous) return

    const dx = next.x - previous.x
    const dy = next.y - previous.y
    if (dx !== 0 || dy !== 0) {
      const scale = this.worldPerPixel()
      pan(this.goal, -dx * scale, dy * scale)
    }
    if (next.distance > 0 && previous.distance > 0) {
      const factor = previous.distance / next.distance
      if (Number.isFinite(factor) && factor > 0 && factor !== 1) {
        const limits = this.distanceLimits()
        // Pinch reads as an immediate zoom, like the wheel; the two-finger pan still damps.
        dolly(this.goal, factor, limits)
        dolly(this.current, factor, limits)
        this.syncMatrices()
      }
    }
    this.startGesture()
    this.events.onChange()
  }

  private readonly handlePointerUp = (event: PointerEvent) => {
    const pointer = this.pointers.get(event.pointerId)
    if (!pointer) return
    this.pointers.delete(event.pointerId)
    try {
      this.element.releasePointerCapture(event.pointerId)
    } catch {}
    const remaining = this.pointers.values().next()
    if (!remaining.done) {
      remaining.value.lastX = remaining.value.x
      remaining.value.lastY = remaining.value.y
    }
    this.lastPinch = this.pinchState()
    if (this.pointers.size === 0) this.gestureStartPending = false
  }

  private readonly handleWheel = (event: WheelEvent) => {
    if (!this.wheelZoom || !this.interactionEnabled || this.flyEnabled) return
    event.preventDefault()
    const delta = event.deltaY
    if (!Number.isFinite(delta) || delta === 0) return

    const limits = this.distanceLimits()
    const factor = delta > 0 ? 1 / ZOOM_STEP : ZOOM_STEP
    // Zoom reads as an immediate response, unlike the damped orbit drag.
    dolly(this.goal, factor, limits)
    dolly(this.current, factor, limits)
    this.syncMatrices()
    this.events.onStart?.()
    this.events.onChange()
  }

  private readonly handleContextMenu = (event: Event) => {
    event.preventDefault()
  }

  private readonly handleMouseMove = (event: MouseEvent) => {
    if (!this.flyEnabled || !this.isLocked) return
    const dx = event.movementX
    const dy = event.movementY
    if ((!dx && !dy) || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    orbit(this.current, -dx * LOOK_SPEED, dy * LOOK_SPEED, PITCH_LIMITS)
    this.goal.yaw = this.current.yaw
    this.goal.pitch = this.current.pitch
    this.syncMatrices()
    this.startFly()
    this.events.onChange()
  }

  private readonly handleLockChange = () => {
    const locked = this.isLocked
    this.keys.clear()
    this.flyStartPending = locked
    this.events.onLockChange(locked)
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    if (!this.flyEnabled || !this.isLocked) return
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

function rigMoved(current: OrbitRig, goal: OrbitRig): boolean {
  if (
    Math.abs(current.yaw - goal.yaw) > SETTLE_EPSILON ||
    Math.abs(current.pitch - goal.pitch) > SETTLE_EPSILON ||
    Math.abs(current.distance - goal.distance) > SETTLE_EPSILON
  ) {
    return true
  }
  for (let index = 0; index < 3; index++) {
    if (Math.abs(current.target[index] - goal.target[index]) > SETTLE_EPSILON) return true
    if (Math.abs(current.pan[index] - goal.pan[index]) > SETTLE_EPSILON) return true
  }
  return false
}

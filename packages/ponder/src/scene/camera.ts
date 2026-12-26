import { mat4 } from "gl-matrix"

import type { Vec3Like } from "../math"
import type { PonderScene } from "./scene"

/** Height of Ponder's reference GUI; all GUI-space measurements scale by `H / 270`. */
export const GUI_REFERENCE_HEIGHT = 270

/** Orthographic depth range used to map scene z into WebGPU clip depth. */
const DEPTH_RANGE = 8192

/** The perspective lens, matching the Litematica viewer. */
const FOV_DEGREES = 50
const NEAR = 0.05
const FAR = 2000
/** Closest the perspective camera gets to the bounds' centre, in blocks. */
const MIN_DISTANCE = 0.5
/** Margin around the bounds' sphere when framing, as in the Litematica viewer. */
const FRAME_MARGIN = 1.05

const DEG_TO_RAD = Math.PI / 180

type Vec3Tuple = readonly [number, number, number]

/** A world-space ray: `origin + t * direction` for `t >= 0`, `direction` normalized. */
export interface SceneRay {
  readonly origin: Vec3Tuple
  readonly direction: Vec3Tuple
}

/**
 * A camera snapshot for one animation frame.
 *
 * `screen` maps scene block coordinates to CSS pixels (x right, y down, +z
 * toward the viewer). `viewProj` maps the same coordinates straight to WebGPU
 * clip space, so the renderer only needs to append model matrices.
 */
export interface SceneCamera {
  /** Column-major scene -> WebGPU clip transform. */
  readonly viewProj: Float32Array
  /**
   * Scene block coordinates -> homogeneous CSS pixel coordinates; divide x and y by
   * the fourth component, which is always 1 for the orthographic camera.
   */
  readonly screen: mat4
  /** Projects a scene point to CSS pixels. */
  sceneToScreen(value: Vec3Like): [number, number]
  /** The view ray through a CSS pixel, pointing away from the viewer. */
  rayThrough(x: number, y: number): SceneRay
  /** CSS pixels per world block; for perspective, at the depth of the bounds' centre. */
  readonly pixelsPerBlock: number
  /** GUI scale factor (`H / 270`). */
  readonly guiScale: number
  /** World-space unit vector that points right on screen. */
  readonly camRight: Vec3Tuple
  /** World-space unit vector that points up on screen. */
  readonly camUp: Vec3Tuple
  /** World-space unit vector along screen depth, toward the viewer. */
  readonly viewDir: Vec3Tuple
}

/**
 * The reader's camera, applied on top of the scene's authored one. Rotations
 * add to the scene's, so authored camera turns still play relative to it.
 */
export interface CameraView {
  /** Degrees added to the scene's `yRotation`. */
  readonly yaw: number
  /** Degrees added to the scene's `xRotation`. */
  readonly pitch: number
  /** Multiplies pixels per block; for perspective, divides the camera distance. */
  readonly zoom: number
  /** CSS pixels the picture is shifted right. */
  readonly panX: number
  /** CSS pixels the picture is shifted down. */
  readonly panY: number
  /**
   * Perspective only: a free camera standing at this world point, looking along
   * the rotation, instead of orbiting the bounds' centre. `zoom` does not apply.
   */
  readonly eye?: Vec3Tuple
}

export const IDENTITY_VIEW: CameraView = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 }

/**
 * Computes the scene camera for a viewport, in the scene's `projection`.
 *
 * Both projections share the rotation `R = RX(xRotation) · RY(yRotation)` applied
 * to `(p - pivot)` with world y flipped, which gives screen axes (x right, y down,
 * z toward the viewer).
 *
 * Orthographic: `M = T(W/2, H/2, 0) · R · S(ppb, -ppb, ppb) · T(-pivot)` with the
 * pivot at the base plate's centre, matching the GUI-space transform that Ponder
 * applies before rendering a scene.
 *
 * Perspective: the pivot is the centre of the level's bounds, and the camera sits
 * on the view axis far enough for a 50° lens to frame the bounds' sphere.
 *
 * The transform is composed in JS numbers so projection stays exact, then the
 * public matrices are float32 for GPU upload.
 */
export function computeCamera(
  scene: PonderScene,
  viewportCssWidth: number,
  viewportCssHeight: number,
  pt: number,
  view: CameraView = IDENTITY_VIEW,
): SceneCamera {
  const width = viewportCssWidth
  const height = viewportCssHeight
  const guiScale = height / GUI_REFERENCE_HEIGHT

  const xRotation = (scene.xRotation.get(pt) + view.pitch) * DEG_TO_RAD
  const yRotation = (scene.yRotation.get(pt) + view.yaw) * DEG_TO_RAD
  const cosX = Math.cos(xRotation)
  const sinX = Math.sin(xRotation)
  const cosY = Math.cos(yRotation)
  const sinY = Math.sin(yRotation)

  // Rows of RX · RY, the world -> camera rotation.
  const r00 = cosY
  const r01 = 0
  const r02 = sinY
  const r10 = sinX * sinY
  const r11 = cosX
  const r12 = -sinX * cosY
  const r20 = -cosX * sinY
  const r21 = sinX
  const r22 = cosX * cosY

  // `screen` reflects world Y before rotating, and screen Y points down, so
  // the world-space camera axes are the inverse of `R · S`, not just `R`.
  const camRight: Vec3Tuple = [r00, -r01, r02]
  const camUp: Vec3Tuple = [-r10, r11, -r12]
  const viewDir: Vec3Tuple = [r20, -r21, r22]

  const centerX = width / 2 + view.panX
  const centerY = height / 2 + view.panY

  // Unit-scale camera axes: s = A · (p - pivot), with A = R · diag(1, -1, 1).
  const a00 = r00
  const a01 = -r01
  const a02 = r02
  const a10 = r10
  const a11 = -r11
  const a12 = r12
  const a20 = r20
  const a21 = -r21
  const a22 = r22

  if (scene.projection === "perspective") {
    const bounds = scene.level.bounds
    const centre: Vec3Tuple = [bounds.x / 2, bounds.y / 2, bounds.z / 2]
    const halfVertical = (FOV_DEGREES * DEG_TO_RAD) / 2
    const focal = height / 2 / Math.tan(halfVertical)
    const radius = Math.hypot(bounds.x, bounds.y, bounds.z) / 2
    // A free camera is the orbit with its pivot on the eye and no distance.
    let pivot = centre
    let distance: number
    if (view.eye) {
      pivot = view.eye
      distance = 0
    } else {
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * (width / height))
      const framed = (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * FRAME_MARGIN
      distance = Math.max(framed / view.zoom, MIN_DISTANCE)
    }
    const centreDepth =
      distance +
      viewDir[0] * (pivot[0] - centre[0]) +
      viewDir[1] * (pivot[1] - centre[1]) +
      viewDir[2] * (pivot[2] - centre[2])
    const pixelsPerBlock = focal / Math.max(centreDepth, MIN_DISTANCE)

    const t0 = -(a00 * pivot[0] + a01 * pivot[1] + a02 * pivot[2])
    const t1 = -(a10 * pivot[0] + a11 * pivot[1] + a12 * pivot[2])
    const t2 = -(a20 * pivot[0] + a21 * pivot[1] + a22 * pivot[2])
    // Depth from the eye along the view axis: w = distance - s.z.
    const w0 = -a20
    const w1 = -a21
    const w2 = -a22
    const w3 = distance - t2

    // Rows of `screen`: X = focal * s.x + cx * w, Y = focal * s.y + cy * w, s.z, w.
    const x0 = focal * a00 + centerX * w0
    const x1 = focal * a01 + centerX * w1
    const x2 = focal * a02 + centerX * w2
    const x3 = focal * t0 + centerX * w3
    const y0 = focal * a10 + centerY * w0
    const y1 = focal * a11 + centerY * w1
    const y2 = focal * a12 + centerY * w2
    const y3 = focal * t1 + centerY * w3

    const screen: mat4 = new Float32Array([
      x0,
      y0,
      a20,
      w0,
      x1,
      y1,
      a21,
      w1,
      x2,
      y2,
      a22,
      w2,
      x3,
      y3,
      t2,
      w3,
    ])

    // The far plane moves back when the bounds reach past it.
    const pivotOffset = Math.hypot(pivot[0] - centre[0], pivot[1] - centre[1], pivot[2] - centre[2])
    const far = Math.max(FAR, distance + pivotOffset + radius)
    // Clip x = 2X/W - w, y = w - 2Y/H, z = depthScale * w + depthBias, w = w,
    // so depth runs from 0 at NEAR to 1 at `far`.
    const depthScale = far / (far - NEAR)
    const depthBias = -NEAR * depthScale
    const viewProj = new Float32Array([
      (2 * x0) / width - w0,
      w0 - (2 * y0) / height,
      depthScale * w0,
      w0,
      (2 * x1) / width - w1,
      w1 - (2 * y1) / height,
      depthScale * w1,
      w1,
      (2 * x2) / width - w2,
      w2 - (2 * y2) / height,
      depthScale * w2,
      w2,
      (2 * x3) / width - w3,
      w3 - (2 * y3) / height,
      depthScale * w3 + depthBias,
      w3,
    ])

    const eye: Vec3Tuple = [
      pivot[0] + viewDir[0] * distance,
      pivot[1] + viewDir[1] * distance,
      pivot[2] + viewDir[2] * distance,
    ]

    return {
      viewProj,
      screen,
      sceneToScreen: (value) => {
        const x = "x" in value ? value.x : value[0]
        const y = "x" in value ? value.y : value[1]
        const z = "x" in value ? value.z : value[2]
        const w = w0 * x + w1 * y + w2 * z + w3
        return [(x0 * x + x1 * y + x2 * z + x3) / w, (y0 * x + y1 * y + y2 * z + y3) / w]
      },
      rayThrough: (x, y) => {
        const right = (x - centerX) / focal
        const down = (y - centerY) / focal
        const dx = right * camRight[0] - down * camUp[0] - viewDir[0]
        const dy = right * camRight[1] - down * camUp[1] - viewDir[1]
        const dz = right * camRight[2] - down * camUp[2] - viewDir[2]
        const length = Math.hypot(dx, dy, dz)
        return { origin: eye, direction: [dx / length, dy / length, dz / length] }
      },
      pixelsPerBlock,
      guiScale,
      camRight,
      camUp,
      viewDir,
    }
  }

  const pixelsPerBlock = 30 * scene.scaleFactor * guiScale * view.zoom
  const { offsetX, offsetZ, size } = scene.basePlate
  const pivot: Vec3Tuple = [size / 2 + offsetX, 1 - scene.yOffset, size / 2 + offsetZ]

  const m00 = a00 * pixelsPerBlock
  const m01 = a01 * pixelsPerBlock
  const m02 = a02 * pixelsPerBlock
  const m10 = a10 * pixelsPerBlock
  const m11 = a11 * pixelsPerBlock
  const m12 = a12 * pixelsPerBlock
  const m20 = a20 * pixelsPerBlock
  const m21 = a21 * pixelsPerBlock
  const m22 = a22 * pixelsPerBlock

  const tx = centerX - (m00 * pivot[0] + m01 * pivot[1] + m02 * pivot[2])
  const ty = centerY - (m10 * pivot[0] + m11 * pivot[1] + m12 * pivot[2])
  const tz = -(m20 * pivot[0] + m21 * pivot[1] + m22 * pivot[2])

  const screen: mat4 = new Float32Array([
    m00,
    m10,
    m20,
    0,
    m01,
    m11,
    m21,
    0,
    m02,
    m12,
    m22,
    0,
    tx,
    ty,
    tz,
    1,
  ])

  // `clip · screen`, where clip maps CSS pixels to WebGPU clip space:
  // x_ndc = 2x/W - 1, y_ndc = 1 - 2y/H, depth = 0.5 - z/8192.
  const clip = mat4.fromValues(
    2 / width,
    0,
    0,
    0,
    0,
    -2 / height,
    0,
    0,
    0,
    0,
    -1 / DEPTH_RANGE,
    0,
    -1,
    1,
    0.5,
    1,
  )
  // gl-matrix always allocates a Float32Array; its declared type is broader.
  const viewProj = mat4.multiply(mat4.create(), clip, screen) as Float32Array
  // Front of the depth range, in blocks: every rendered point lies behind a ray origin there.
  const front = DEPTH_RANGE / 2 / pixelsPerBlock

  return {
    viewProj,
    screen,
    sceneToScreen: (value) => {
      const x = "x" in value ? value.x : value[0]
      const y = "x" in value ? value.y : value[1]
      const z = "x" in value ? value.z : value[2]
      return [m00 * x + m01 * y + m02 * z + tx, m10 * x + m11 * y + m12 * z + ty]
    },
    rayThrough: (x, y) => {
      const right = (x - centerX) / pixelsPerBlock
      const down = (y - centerY) / pixelsPerBlock
      return {
        origin: [
          pivot[0] + right * camRight[0] - down * camUp[0] + front * viewDir[0],
          pivot[1] + right * camRight[1] - down * camUp[1] + front * viewDir[1],
          pivot[2] + right * camRight[2] - down * camUp[2] + front * viewDir[2],
        ],
        direction: [-viewDir[0], -viewDir[1], -viewDir[2]],
      }
    },
    pixelsPerBlock,
    guiScale,
    camRight,
    camUp,
    viewDir,
  }
}

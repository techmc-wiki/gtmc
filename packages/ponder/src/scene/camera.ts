import { mat4 } from "gl-matrix"

import type { Vec3Like } from "../math"
import type { PonderScene } from "./scene"

/** Height of Ponder's reference GUI; all GUI-space measurements scale by `H / 270`. */
export const GUI_REFERENCE_HEIGHT = 270

/** Orthographic depth range used to map scene z into WebGPU clip depth. */
const DEPTH_RANGE = 8192

const DEG_TO_RAD = Math.PI / 180

type Vec3Tuple = readonly [number, number, number]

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
  /** Scene block coordinates -> CSS pixel coordinates. */
  readonly screen: mat4
  /** Projects a scene point to CSS pixels. */
  sceneToScreen(value: Vec3Like): [number, number]
  /** CSS pixels per world block. */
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
  /** Multiplies pixels per block. */
  readonly zoom: number
  /** CSS pixels the picture is shifted right. */
  readonly panX: number
  /** CSS pixels the picture is shifted down. */
  readonly panY: number
}

export const IDENTITY_VIEW: CameraView = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 }

/**
 * Computes the orthographic Ponder camera for a viewport.
 *
 * `M = T(W/2, H/2, 0) · RX(xRotation) · RY(yRotation) · S(ppb, -ppb, ppb) ·
 * T(-size/2 - offsetX, -1 + yOffset, -size/2 - offsetZ)`, matching the
 * GUI-space transform that Ponder applies before rendering a scene.
 *
 * The transform is composed in JS numbers so projection stays exact, then the
 * public matrix is float32 for GPU upload.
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
  const pixelsPerBlock = 30 * scene.scaleFactor * guiScale * view.zoom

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

  const { offsetX, offsetZ, size } = scene.basePlate

  // S · T_scene, folded into the rotation below.
  const ux = pixelsPerBlock * (-size / 2 - offsetX)
  const uy = -pixelsPerBlock * (-1 + scene.yOffset)
  const uz = pixelsPerBlock * (-size / 2 - offsetZ)

  const a00 = r00 * pixelsPerBlock
  const a01 = r01 * -pixelsPerBlock
  const a02 = r02 * pixelsPerBlock
  const a10 = r10 * pixelsPerBlock
  const a11 = r11 * -pixelsPerBlock
  const a12 = r12 * pixelsPerBlock
  const a20 = r20 * pixelsPerBlock
  const a21 = r21 * -pixelsPerBlock
  const a22 = r22 * pixelsPerBlock

  const tx = width / 2 + view.panX + r00 * ux + r01 * uy + r02 * uz
  const ty = height / 2 + view.panY + r10 * ux + r11 * uy + r12 * uz
  const tz = r20 * ux + r21 * uy + r22 * uz

  const screen: mat4 = new Float32Array([
    a00,
    a10,
    a20,
    0,
    a01,
    a11,
    a21,
    0,
    a02,
    a12,
    a22,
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

  return {
    viewProj,
    screen,
    sceneToScreen: (value) => {
      const x = "x" in value ? value.x : value[0]
      const y = "x" in value ? value.y : value[1]
      const z = "x" in value ? value.z : value[2]
      return [a00 * x + a01 * y + a02 * z + tx, a10 * x + a11 * y + a12 * z + ty]
    },
    pixelsPerBlock,
    guiScale,
    // `screen` reflects world Y before rotating, and screen Y points down, so
    // the world-space camera axes are the inverse of `R · S`, not just `R`.
    camRight: [r00, -r01, r02],
    camUp: [-r10, r11, -r12],
    viewDir: [r20, -r21, r22],
  }
}

/// <reference types="@vgpu/wgsl/wgsl-types" />

"use client"

import { useEffect, useRef, useState } from "react"
import useSWR from "swr"
import {
  type Draw,
  draw,
  type Frame,
  frameLoop,
  type FrameLoopHandle,
  type Geometry,
  geometry,
  type Gpu,
  type Surface,
  surface,
} from "vgpu"

import { getSharedGpu } from "@/lib/gpu/shared"

import pointsShader from "./points.wgsl"

export interface ParticleObjectOptions {
  /** URL of the asset to display: SVG, PNG, JPEG, WebP, or GIF. Object URLs from a file input work too. The format is sniffed from the bytes, not the extension. */
  src?: string
  /** Number of particles the asset is rebuilt from. */
  count?: number
  /** Particle size in CSS pixels at the model's distance. */
  size?: number
  /** Random per-particle size variation (0 to 1). */
  sizeVariance?: number
  /** Override color as any CSS color. Empty string keeps the asset's own colors. */
  color?: string
  /** Radius of the cursor's push field in CSS pixels. */
  radius?: number
  /** How hard the cursor pushes particles away. */
  strength?: number
  /** Tangential curl of the push (0 to 2). Particles spiral around the cursor instead of only fleeing it. */
  swirl?: number
  /** How quickly displaced particles spring back home. */
  spring?: number
  /** Velocity damping (0 to 1). Lower values keep particles wobbling longer. */
  damping?: number
  /** Idle shimmer of the resting particles (0 disables). */
  drift?: number
  /** Background color behind the particles. Empty string keeps the canvas transparent. */
  background?: string
  /** Size of the longest side of the asset in scene units. The camera sits about 4 units away. */
  scale?: number
  /** Horizontal offset of the asset in scene units. */
  xOffset?: number
  /** Vertical offset of the asset in scene units. */
  yOffset?: number
  /** Strength of the floating bob animation (0 disables). */
  floatIntensity?: number
  /** Strength of the idle rocking rotation (0 disables). */
  rotationIntensity?: number
  /** Speed of the float and rocking animation. */
  floatSpeed?: number
  /** Let the user orbit the camera by dragging. */
  orbit?: boolean
  /** Let the user zoom with the scroll wheel or pinch. */
  zoom?: boolean
  /** Spin the camera around the asset turntable-style. */
  autoRotate?: boolean
  /** Turntable speed when autoRotate is on. */
  autoRotateSpeed?: number
  /** Camera field of view in degrees. */
  fov?: number
  /** Camera distance from the center of the asset. */
  cameraDistance?: number
  /** Called after an asset finishes loading. */
  onLoad?: (() => void) | null
  /** Called when an asset fails to load. */
  onError?: ((error: unknown) => void) | null
}

type ParticleObjectRuntimeOptions = ParticleObjectOptions & {
  assetData?: ArrayBuffer
  assetError?: unknown
}

type ParticleObjectConfig = Required<ParticleObjectOptions> & {
  assetData?: ArrayBuffer
  assetError?: unknown
}

export interface ParticleObjectElements {
  /** Canvas the scene renders to. */
  canvas: HTMLCanvasElement
}

export interface ParticleObjectInstance {
  /** Update options live. Changing src loads the new asset. */
  setOptions: (options: ParticleObjectRuntimeOptions) => void
  /** Re-read canvas size. Call when the element is resized. */
  resize: () => void
  /** Stop the loop and release all GPU resources. */
  destroy: () => void
}

const DEFAULTS: Required<ParticleObjectOptions> = {
  src: "",
  count: 14000,
  size: 2.4,
  sizeVariance: 0.6,
  color: "",
  radius: 110,
  strength: 1,
  swirl: 0.6,
  spring: 1,
  damping: 0.35,
  drift: 0.6,
  background: "",
  scale: 3,
  xOffset: 0,
  yOffset: 0,
  floatIntensity: 2,
  rotationIntensity: 1,
  floatSpeed: 2,
  orbit: true,
  zoom: false,
  autoRotate: false,
  autoRotateSpeed: 2,
  fov: 65,
  cameraDistance: 4.2,
  onLoad: null,
  onError: null,
}

const CAMERA_DIR = { x: 0, y: -1, z: 4 }
const CAMERA_LENGTH = Math.hypot(CAMERA_DIR.x, CAMERA_DIR.y, CAMERA_DIR.z)
const BASE_YAW = Math.atan2(CAMERA_DIR.x, CAMERA_DIR.z)
const BASE_PITCH = Math.asin(CAMERA_DIR.y / CAMERA_LENGTH)
const MODEL_LIFT = 0.3
const RASTER_SIZE = 420
const NEAR = 0.1
const FAR = 200
const MIN_DISTANCE = 0.8
const MAX_DISTANCE = 100
const MAX_PITCH = 1.45
const INSTANCE_STRIDE = 8
const INSTANCE_ATTRIBUTES = {
  home: "float32x3",
  color: "float32x3",
  shade: "float32",
  seed: "float32",
} as const
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

type Mat4 = Float32Array

interface SceneValues {
  model: Mat4
  view: Mat4
  view_proj: Mat4
  tint: [number, number, number, number]
  time: number
  drift: number
  size: number
  variance: number
  dpr: number
  ref_dist: number
  use_tint: number
  resolution: [number, number]
}

/**
 * Cached bounding-rect reader, matching Canvas UI's internal
 * `rect-cache` helper: avoids layout thrash from per-pointermove
 * `getBoundingClientRect` calls by invalidating on resize/scroll.
 */
interface RectCache {
  /** Latest cached DOMRect for the target element. */
  readonly current: DOMRect
  /** Stop observing and release listeners. */
  destroy: () => void
}

function createRectCache(element: HTMLElement): RectCache {
  let rect = element.getBoundingClientRect()

  const refresh = () => {
    rect = element.getBoundingClientRect()
  }

  const observer = new ResizeObserver(refresh)
  observer.observe(element)
  window.addEventListener("resize", refresh, { passive: true })
  window.addEventListener("scroll", refresh, { passive: true, capture: true })

  return {
    get current() {
      return rect
    },
    destroy() {
      observer.disconnect()
      window.removeEventListener("resize", refresh)
      window.removeEventListener("scroll", refresh, { capture: true })
    },
  }
}

async function fetchParticleAsset(src: string) {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.arrayBuffer()
}

let colorContext: CanvasRenderingContext2D | null | undefined

/** Resolve any CSS color to linear-free sRGB bytes in the 0..1 range. */
function parseCssColor(input: string, out: [number, number, number, number]) {
  if (colorContext === undefined) {
    const scratch = document.createElement("canvas")
    scratch.width = 1
    scratch.height = 1
    colorContext = scratch.getContext("2d", { willReadFrequently: true })
  }
  if (!colorContext) {
    out[0] = 1
    out[1] = 1
    out[2] = 1
    out[3] = 1
    return out
  }
  colorContext.clearRect(0, 0, 1, 1)
  colorContext.fillStyle = "#000000"
  colorContext.fillStyle = input
  colorContext.fillRect(0, 0, 1, 1)
  const data = colorContext.getImageData(0, 0, 1, 1).data
  out[0] = data[0] / 255
  out[1] = data[1] / 255
  out[2] = data[2] / 255
  out[3] = data[3] / 255
  return out
}

function multiply(out: Mat4, a: Mat4, b: Mat4) {
  // `out` must not alias `a` or `b`.
  for (let column = 0; column < 4; column++) {
    const b0 = b[column * 4]
    const b1 = b[column * 4 + 1]
    const b2 = b[column * 4 + 2]
    const b3 = b[column * 4 + 3]
    out[column * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[column * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[column * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[column * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
  return out
}

/** WebGPU clip space (z in 0..1), column-major. */
function perspective(out: Mat4, fovY: number, aspect: number, near: number, far: number) {
  const f = 1 / Math.tan(fovY / 2)
  out.fill(0)
  out[0] = f / Math.max(aspect, 1e-6)
  out[5] = f
  out[10] = far / (near - far)
  out[11] = -1
  out[14] = (near * far) / (near - far)
  return out
}

/** Right-handed look-at view matrix, column-major. Writes the camera's world basis. */
function lookAt(
  out: Mat4,
  right: Float32Array,
  up: Float32Array,
  eye: Float32Array,
  target: Float32Array,
) {
  let zx = eye[0] - target[0]
  let zy = eye[1] - target[1]
  let zz = eye[2] - target[2]
  const zLength = Math.hypot(zx, zy, zz) || 1
  zx /= zLength
  zy /= zLength
  zz /= zLength

  // right = normalize(cross(worldUp, back))
  let xx = zz
  let xy = 0
  let xz = -zx
  const xLength = Math.hypot(xx, xy, xz) || 1
  xx /= xLength
  xy /= xLength
  xz /= xLength

  // up = cross(back, right)
  const yx = zy * xz - zz * xy
  const yy = zz * xx - zx * xz
  const yz = zx * xy - zy * xx

  right[0] = xx
  right[1] = xy
  right[2] = xz
  up[0] = yx
  up[1] = yy
  up[2] = yz

  out[0] = xx
  out[1] = yx
  out[2] = zx
  out[3] = 0
  out[4] = xy
  out[5] = yy
  out[6] = zy
  out[7] = 0
  out[8] = xz
  out[9] = yz
  out[10] = zz
  out[11] = 0
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2])
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2])
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2])
  out[15] = 1
  return out
}

/** Translation * rotation (XYZ) * uniform scale, column-major. */
function composeModel(
  out: Mat4,
  x: number,
  y: number,
  z: number,
  scale: number,
  rx: number,
  ry: number,
  rz: number,
) {
  const cx = Math.cos(rx)
  const sx = Math.sin(rx)
  const cy = Math.cos(ry)
  const sy = Math.sin(ry)
  const cz = Math.cos(rz)
  const sz = Math.sin(rz)

  const r00 = cy * cz
  const r01 = -cy * sz
  const r02 = sy
  const r10 = cx * sz + sx * sy * cz
  const r11 = cx * cz - sx * sy * sz
  const r12 = -sx * cy
  const r20 = sx * sz - cx * sy * cz
  const r21 = sx * cz + cx * sy * sz
  const r22 = cx * cy

  out[0] = r00 * scale
  out[1] = r10 * scale
  out[2] = r20 * scale
  out[3] = 0
  out[4] = r01 * scale
  out[5] = r11 * scale
  out[6] = r21 * scale
  out[7] = 0
  out[8] = r02 * scale
  out[9] = r12 * scale
  out[10] = r22 * scale
  out[11] = 0
  out[12] = x
  out[13] = y
  out[14] = z
  out[15] = 1
  return out
}

function invert(out: Mat4, m: Mat4) {
  const a00 = m[0]
  const a01 = m[1]
  const a02 = m[2]
  const a03 = m[3]
  const a10 = m[4]
  const a11 = m[5]
  const a12 = m[6]
  const a13 = m[7]
  const a20 = m[8]
  const a21 = m[9]
  const a22 = m[10]
  const a23 = m[11]
  const a30 = m[12]
  const a31 = m[13]
  const a32 = m[14]
  const a33 = m[15]

  const b00 = a00 * a11 - a01 * a10
  const b01 = a00 * a12 - a02 * a10
  const b02 = a00 * a13 - a03 * a10
  const b03 = a01 * a12 - a02 * a11
  const b04 = a01 * a13 - a03 * a11
  const b05 = a02 * a13 - a03 * a12
  const b06 = a20 * a31 - a21 * a30
  const b07 = a20 * a32 - a22 * a30
  const b08 = a20 * a33 - a23 * a30
  const b09 = a21 * a32 - a22 * a31
  const b10 = a21 * a33 - a23 * a31
  const b11 = a22 * a33 - a23 * a32

  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
  if (!det) {
    out.set(IDENTITY)
    return out
  }
  const inv = 1 / det

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * inv
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * inv
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * inv
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * inv
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * inv
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * inv
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * inv
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * inv
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * inv
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * inv
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * inv
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * inv
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * inv
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * inv
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * inv
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * inv
  return out
}

/** Transform a clip-space point by an inverse projection to world space. */
function unproject(out: Float32Array, inverse: Mat4, x: number, y: number, z: number) {
  const w = inverse[3] * x + inverse[7] * y + inverse[11] * z + inverse[15] || 1
  const inv = 1 / w
  out[0] = (inverse[0] * x + inverse[4] * y + inverse[8] * z + inverse[12]) * inv
  out[1] = (inverse[1] * x + inverse[5] * y + inverse[9] * z + inverse[13]) * inv
  out[2] = (inverse[2] * x + inverse[6] * y + inverse[10] * z + inverse[14]) * inv
}

function transformPoint(out: Float32Array, m: Mat4, x: number, y: number, z: number) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12]
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13]
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14]
}

function transformDirection(out: Float32Array, m: Mat4, x: number, y: number, z: number) {
  let dx = m[0] * x + m[4] * y + m[8] * z
  let dy = m[1] * x + m[5] * y + m[9] * z
  let dz = m[2] * x + m[6] * y + m[10] * z
  const length = Math.hypot(dx, dy, dz) || 1
  dx /= length
  dy /= length
  dz /= length
  out[0] = dx
  out[1] = dy
  out[2] = dz
}

function createSceneValues(): SceneValues {
  const model = new Float32Array(IDENTITY)
  return {
    model,
    view: new Float32Array(IDENTITY),
    view_proj: new Float32Array(IDENTITY),
    tint: [1, 1, 1, 1],
    time: 0,
    drift: 0,
    size: 1,
    variance: 0,
    dpr: 1,
    ref_dist: 1,
    use_tint: 0,
    resolution: [1, 1],
  }
}

interface CloudSample {
  positions: Float32Array
  colors: Float32Array
  shades: Float32Array
}

function sampleImage(data: ImageData, count: number): CloudSample {
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const shades = new Float32Array(count)

  const pixels: number[] = []
  const weights: number[] = []
  let totalWeight = 0
  for (let i = 0; i < data.width * data.height; i++) {
    const alpha = data.data[i * 4 + 3]
    if (alpha < 10) continue
    totalWeight += alpha
    pixels.push(i)
    weights.push(totalWeight)
  }
  if (pixels.length === 0) return { positions, colors, shades }

  const longest = Math.max(data.width, data.height)
  for (let i = 0; i < count; i++) {
    const pick = Math.random() * totalWeight
    let lo = 0
    let hi = weights.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (weights[mid] < pick) lo = mid + 1
      else hi = mid
    }
    const p = pixels[lo]
    const px = p % data.width
    const py = Math.floor(p / data.width)
    positions[i * 3] = (px + Math.random() - data.width / 2) / longest
    positions[i * 3 + 1] = -(py + Math.random() - data.height / 2) / longest
    positions[i * 3 + 2] = (Math.random() - 0.5) * 0.02
    colors[i * 3] = data.data[p * 4] / 255
    colors[i * 3 + 1] = data.data[p * 4 + 1] / 255
    colors[i * 3 + 2] = data.data[p * 4 + 2] / 255
    shades[i] = 1
  }

  return { positions, colors, shades }
}

function normalizeCloud(sample: CloudSample) {
  const p = sample.positions
  if (p.length === 0) return
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i])
    maxX = Math.max(maxX, p[i])
    minY = Math.min(minY, p[i + 1])
    maxY = Math.max(maxY, p[i + 1])
    minZ = Math.min(minZ, p[i + 2])
    maxZ = Math.max(maxZ, p[i + 2])
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const cz = (minZ + maxZ) / 2
  const inv = 1 / Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-4)
  for (let i = 0; i < p.length; i += 3) {
    p[i] = (p[i] - cx) * inv
    p[i + 1] = (p[i + 1] - cy) * inv
    p[i + 2] = (p[i + 2] - cz) * inv
  }
}

function sniffKind(bytes: Uint8Array): "svg" | "bitmap" | null {
  if (bytes.length < 4) return null
  const ascii = (start: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      if (bytes[start + i] !== text.charCodeAt(i)) return false
    }
    return true
  }
  if (bytes[0] === 0x89 && ascii(1, "PNG")) return "bitmap"
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "bitmap"
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "bitmap"
  if (ascii(0, "GIF8")) return "bitmap"
  let head = ""
  try {
    head = new TextDecoder()
      .decode(bytes.subarray(0, 2048))
      .replace(/^\uFEFF/, "")
      .trimStart()
  } catch {
    return null
  }
  if (head.startsWith("<")) {
    return head.includes("<svg") ? "svg" : null
  }
  return null
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  const { promise, resolve, reject } = Promise.withResolvers<HTMLImageElement>()
  const image = new Image()
  image.addEventListener("load", () => resolve(image), { once: true })
  image.addEventListener("error", () => reject(new Error("Could not decode the image")), {
    once: true,
  })
  image.src = url
  return promise
}

async function rasterizeImage(blob: Blob): Promise<ImageData> {
  const url = URL.createObjectURL(blob)
  try {
    const image = await loadImageElement(url)
    const width = image.naturalWidth || 1024
    const height = image.naturalHeight || 1024
    const ratio = Math.min(1, RASTER_SIZE / Math.max(width, height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width * ratio))
    canvas.height = Math.max(1, Math.round(height * ratio))
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("2d context unavailable")
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function createParticleObject(
  elements: ParticleObjectElements,
  options: ParticleObjectRuntimeOptions = {},
): ParticleObjectInstance {
  const { canvas } = elements
  const config: ParticleObjectConfig = { ...DEFAULTS, ...options }

  let disposed = false
  let gpu: Gpu | null = null
  let target: Surface | null = null
  let values: SceneValues | null = null
  let slot: { geometry: Geometry; draw: Draw } | null = null
  let instanceData: Float32Array<ArrayBuffer> | null = null
  let homes: Float32Array | null = null
  let velocities: Float32Array | null = null
  let particleCount = 0
  let builtCount = -1
  let assetImage: ImageData | null = null
  let loadedSrc: string | null = null
  let loadedAssetData: ArrayBuffer | undefined
  let loadedAssetError: unknown
  let loadToken = 0

  let loop: FrameLoopHandle | null = null
  let inView = true
  let lastTime = 0
  let elapsed = Math.random() * 100
  let time = Math.random() * 100

  let reducedMotion = false
  let yaw = BASE_YAW
  let pitch = BASE_PITCH
  let orbitDistance = config.cameraDistance
  let dragging = false

  let pointerX = 0
  let pointerY = 0
  let pointerActive = false
  let pointerSpeed = 0
  let lastPointerX = 0
  let lastPointerY = 0
  let lastPointerTime = 0
  let shoveX = 0
  let shoveY = 0

  const cameraEye = new Float32Array(3)
  const cameraRight = new Float32Array(3)
  const cameraUp = new Float32Array(3)
  const cameraTarget = new Float32Array(3)
  const projection = new Float32Array(16)
  const inverseModel = new Float32Array(16)
  const inverseViewProj = new Float32Array(16)
  const rayNear = new Float32Array(3)
  const rayFar = new Float32Array(3)
  const localOrigin = new Float32Array(3)
  const localDirection = new Float32Array(3)
  const localShove = new Float32Array(3)

  const rectCache = createRectCache(canvas)

  let cachedBackground = "\u0000"
  let cachedClear: [number, number, number, number] = [0, 0, 0, 0]
  function backgroundClear(color: string): [number, number, number, number] {
    if (color === cachedBackground) return cachedClear
    cachedBackground = color
    if (!color) {
      cachedClear = [0, 0, 0, 0]
    } else {
      const parsed: [number, number, number, number] = [0, 0, 0, 1]
      parseCssColor(color, parsed)
      cachedClear = [parsed[0], parsed[1], parsed[2], 1]
    }
    return cachedClear
  }

  let cachedTintSource = "\u0000"
  function applyOptions() {
    if (target) target.clearColor = backgroundClear(config.background)
    if (!values) return
    if (config.color !== cachedTintSource) {
      cachedTintSource = config.color
      if (config.color) {
        const parsed: [number, number, number, number] = [0, 0, 0, 1]
        parseCssColor(config.color, parsed)
        values.tint[0] = parsed[0]
        values.tint[1] = parsed[1]
        values.tint[2] = parsed[2]
        values.use_tint = 1
      } else {
        values.use_tint = 0
      }
    }
    values.drift = reducedMotion ? 0 : Math.max(config.drift, 0)
    values.size = Math.max(config.size, 0.1)
    values.variance = Math.min(Math.max(config.sizeVariance, 0), 1)
    values.ref_dist = config.cameraDistance
  }

  function disposeSlot() {
    if (!slot) return
    slot.draw.dispose()
    slot.geometry.destroy()
    slot = null
    instanceData = null
    homes = null
    velocities = null
    particleCount = 0
  }

  function clearAsset() {
    assetImage = null
    builtCount = -1
    stopLoop()
    disposeSlot()
  }

  function buildCloud() {
    if (!gpu || !values || !assetImage) return
    const count = Math.max(Math.round(config.count), 16)
    if (count === builtCount && slot) return
    builtCount = count
    stopLoop()
    disposeSlot()

    const sample = sampleImage(assetImage, count)
    normalizeCloud(sample)

    const data = new Float32Array(count * INSTANCE_STRIDE)
    for (let i = 0; i < count; i++) {
      const base = i * INSTANCE_STRIDE
      data[base] = sample.positions[i * 3]
      data[base + 1] = sample.positions[i * 3 + 1]
      data[base + 2] = sample.positions[i * 3 + 2]
      data[base + 3] = sample.colors[i * 3]
      data[base + 4] = sample.colors[i * 3 + 1]
      data[base + 5] = sample.colors[i * 3 + 2]
      data[base + 6] = sample.shades[i]
      data[base + 7] = Math.random()
    }

    instanceData = data
    homes = sample.positions
    velocities = new Float32Array(count * 3)
    particleCount = count

    const buffer = geometry(gpu, {
      buffers: [
        {
          data,
          attributes: INSTANCE_ATTRIBUTES,
          stride: INSTANCE_STRIDE * 4,
          stepMode: "instance",
        },
      ],
      vertexCount: 6,
    })
    const call = draw(gpu, {
      shader: pointsShader,
      geometry: buffer,
      blend: "premultiplied",
      depth: { write: true, compare: "less-equal" },
      set: { scene: values },
    })
    slot = { geometry: buffer, draw: call }
    applyOptions()
    startLoop()
  }

  async function loadAsset() {
    const src = config.src
    if (
      src === loadedSrc &&
      config.assetData === loadedAssetData &&
      config.assetError === loadedAssetError
    ) {
      return
    }
    loadedSrc = src
    loadedAssetData = config.assetData
    loadedAssetError = config.assetError
    const token = ++loadToken
    if (!src) {
      clearAsset()
      return
    }
    if (config.assetError) {
      config.onError?.(config.assetError)
      return
    }
    if (!config.assetData) return
    try {
      const buffer = config.assetData
      const bytes = new Uint8Array(buffer)
      const kind = sniffKind(bytes)
      if (!kind) throw new Error("Unrecognized asset format")
      if (disposed || token !== loadToken) return

      const blob = new Blob([buffer], {
        type: kind === "svg" ? "image/svg+xml" : "",
      })
      const data = await rasterizeImage(blob)
      if (disposed || token !== loadToken) return
      assetImage = data
      builtCount = -1
      buildCloud()
      config.onLoad?.()
    } catch (error) {
      if (disposed || token !== loadToken) return
      config.onError?.(error)
    }
  }

  function updateCamera(delta: number, aspect: number) {
    if (!values) return
    if (config.autoRotate && !reducedMotion && !dragging) {
      yaw += delta * 0.4 * Math.max(config.autoRotateSpeed, -8)
    }
    yaw %= Math.PI * 2
    pitch = Math.min(Math.max(pitch, -MAX_PITCH), MAX_PITCH)
    const cosPitch = Math.cos(pitch)
    cameraEye[0] = orbitDistance * cosPitch * Math.sin(yaw)
    cameraEye[1] = orbitDistance * Math.sin(pitch)
    cameraEye[2] = orbitDistance * cosPitch * Math.cos(yaw)
    cameraTarget[0] = 0
    cameraTarget[1] = 0
    cameraTarget[2] = 0
    lookAt(values.view, cameraRight, cameraUp, cameraEye, cameraTarget)
    perspective(
      projection,
      (Math.min(Math.max(config.fov, 1), 179) * Math.PI) / 180,
      aspect,
      NEAR,
      FAR,
    )
    multiply(values.view_proj, projection, values.view)
  }

  function updateModel(delta: number) {
    if (!values) return
    let rx = 0
    let ry = 0
    let rz = 0
    let bob = 0
    if (!reducedMotion) {
      elapsed += delta * config.floatSpeed
      rx = (Math.cos(elapsed / 4) / 8) * config.rotationIntensity
      ry = (Math.sin(elapsed / 4) / 8) * config.rotationIntensity
      rz = (Math.sin(elapsed / 4) / 20) * config.rotationIntensity
      bob = (Math.sin(elapsed / 1.5) / 10) * config.floatIntensity
      time += delta
    }
    composeModel(
      values.model,
      config.xOffset,
      MODEL_LIFT + config.yOffset + bob,
      0,
      Math.max(config.scale, 1e-4),
      rx,
      ry,
      rz,
    )
    values.time = time
  }

  function simulate(delta: number) {
    const p = instanceData
    const h = homes
    const v = velocities
    const current = values
    if (!p || !h || !v || !current || particleCount === 0) return

    const stiffness = 60 * Math.max(config.spring, 0.05)
    const dampingRate = 3 + 12 * Math.min(Math.max(config.damping, 0), 1)
    const decay = Math.exp(-dampingRate * delta)

    let pushing = false
    let ox = 0
    let oy = 0
    let oz = 0
    let dx = 0
    let dy = 0
    let dz = 1
    let localRadius = 0
    let pushAccel = 0
    let shove = 0

    if (pointerActive && !reducedMotion && config.strength > 0 && target) {
      const [pixelWidth, pixelHeight] = target.size
      const dpr = target.dpr
      const width = Math.max(pixelWidth / dpr, 1)
      const height = Math.max(pixelHeight / dpr, 1)
      const ndcX = (pointerX / width) * 2 - 1
      const ndcY = 1 - (pointerY / height) * 2

      invert(inverseViewProj, current.view_proj)
      unproject(rayNear, inverseViewProj, ndcX, ndcY, 0)
      unproject(rayFar, inverseViewProj, ndcX, ndcY, 1)

      invert(inverseModel, current.model)
      transformPoint(localOrigin, inverseModel, rayNear[0], rayNear[1], rayNear[2])
      transformDirection(
        localDirection,
        inverseModel,
        rayFar[0] - rayNear[0],
        rayFar[1] - rayNear[1],
        rayFar[2] - rayNear[2],
      )

      const scale = Math.max(config.scale, 1e-4)
      const cameraDistance = Math.hypot(
        cameraEye[0] - current.model[12],
        cameraEye[1] - current.model[13],
        cameraEye[2] - current.model[14],
      )
      const worldPerPx =
        (2 *
          Math.max(cameraDistance, 1e-4) *
          Math.tan((Math.min(Math.max(config.fov, 1), 179) * Math.PI) / 180 / 2)) /
        height

      localRadius = (Math.max(config.radius, 1) * worldPerPx) / scale
      pushAccel = 26 * config.strength
      shove = Math.min(pointerSpeed / 900, 2) * 14 * config.strength
      transformDirection(
        localShove,
        inverseModel,
        cameraRight[0] * shoveX - cameraUp[0] * shoveY,
        cameraRight[1] * shoveX - cameraUp[1] * shoveY,
        cameraRight[2] * shoveX - cameraUp[2] * shoveY,
      )

      ox = localOrigin[0]
      oy = localOrigin[1]
      oz = localOrigin[2]
      dx = localDirection[0]
      dy = localDirection[1]
      dz = localDirection[2]
      pushing = true
    }

    const swirl = Math.min(Math.max(config.swirl, 0), 2)
    const r2max = localRadius * localRadius

    for (let i = 0; i < particleCount; i++) {
      const ix = i * INSTANCE_STRIDE
      const hx = i * 3
      const hz = hx + 2
      let vx = v[hx]
      let vy = v[hx + 1]
      let vz = v[hz]

      if (pushing) {
        const wx = p[ix] - ox
        const wy = p[ix + 1] - oy
        const wz = p[ix + 2] - oz
        const t = Math.max(wx * dx + wy * dy + wz * dz, 0)
        let rx = wx - dx * t
        let ry = wy - dy * t
        let rz = wz - dz * t
        const dist2 = rx * rx + ry * ry + rz * rz
        if (dist2 < r2max) {
          const dist = Math.sqrt(dist2)
          const inv = 1 / Math.max(dist, 1e-5)
          rx *= inv
          ry *= inv
          rz *= inv
          const fall = 1 - dist / localRadius
          const f = fall * fall * delta
          const tx = dy * rz - dz * ry
          const ty = dz * rx - dx * rz
          const tz = dx * ry - dy * rx
          vx += (rx + tx * swirl) * pushAccel * f + localShove[0] * shove * f
          vy += (ry + ty * swirl) * pushAccel * f + localShove[1] * shove * f
          vz += (rz + tz * swirl) * pushAccel * f + localShove[2] * shove * f
        }
      }

      vx += (h[hx] - p[ix]) * stiffness * delta
      vy += (h[hx + 1] - p[ix + 1]) * stiffness * delta
      vz += (h[hz] - p[ix + 2]) * stiffness * delta
      vx *= decay
      vy *= decay
      vz *= decay
      p[ix] += vx * delta
      p[ix + 1] += vy * delta
      p[ix + 2] += vz * delta
      v[hx] = vx
      v[hx + 1] = vy
      v[hx + 2] = vz
    }
  }

  function tick(frame: Frame) {
    const current = slot
    const currentValues = values
    const canvasTarget = target
    const data = instanceData
    if (!current || !currentValues || !canvasTarget || !data || particleCount === 0) return

    const now = performance.now()
    const delta = lastTime ? Math.min((now - lastTime) / 1000, 1 / 30) : 0
    lastTime = now

    const [pixelWidth, pixelHeight] = canvasTarget.size
    const aspect = pixelWidth / Math.max(pixelHeight, 1)

    updateCamera(delta, aspect)
    updateModel(delta)
    pointerSpeed *= Math.exp(-3 * delta)
    if (delta > 0) simulate(delta)

    currentValues.dpr = canvasTarget.dpr
    currentValues.resolution[0] = pixelWidth
    currentValues.resolution[1] = pixelHeight

    current.draw.set({ scene: currentValues })
    current.geometry.write(data)

    frame.pass(canvasTarget, (pass) => {
      pass.draw(current.draw, { instances: particleCount })
    })
  }

  function startLoop() {
    if (loop || disposed || !gpu || !inView || !slot) return
    try {
      loop = frameLoop(gpu, tick)
    } catch {
      loop = null
    }
  }

  function stopLoop() {
    if (!loop) return
    loop.stop()
    loop = null
    lastTime = 0
  }

  function resize() {
    // The surface keeps the canvas sized through its own auto-resize hook;
    // the next tick re-reads the device size for the projection and shader.
    lastTime = 0
  }

  function init() {
    void getSharedGpu()
      .then((ready) => {
        if (disposed) return
        let created: Surface
        try {
          created = surface(ready, canvas, {
            alphaMode: "premultiplied",
            clearColor: backgroundClear(config.background),
            depth: true,
            dpr: [1, 2],
          })
        } catch {
          // No WebGPU surface: the canvas stays transparent and the static fallback shows.
          return
        }
        gpu = ready
        target = created
        values = createSceneValues()
        try {
          applyOptions()
          buildCloud()
        } catch (error) {
          console.error("ParticleObject:", error)
        }
        if (inView) startLoop()
      })
      .catch(() => {
        // A browser without WebGPU leaves the decorative canvas transparent.
      })
  }

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
  reducedMotion = motionQuery.matches
  const onMotionChange = () => {
    reducedMotion = motionQuery.matches
    applyOptions()
  }
  motionQuery.addEventListener("change", onMotionChange)

  const resizeObserver = new ResizeObserver(() => resize())
  resizeObserver.observe(canvas)

  const pointers = new Map<number, { x: number; y: number }>()
  let dragX = 0
  let dragY = 0
  let pinchDistance = 0

  function pointerSeparation() {
    let first: { x: number; y: number } | undefined
    let second: { x: number; y: number } | undefined
    for (const point of pointers.values()) {
      if (!first) first = point
      else {
        second = point
        break
      }
    }
    if (!first || !second) return 0
    return Math.max(Math.hypot(first.x - second.x, first.y - second.y), 1)
  }

  function onPointerDown(event: PointerEvent) {
    if (!config.orbit && !config.zoom) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size === 2) {
      dragging = false
      pinchDistance = pointerSeparation()
    } else if (pointers.size === 1 && config.orbit) {
      dragging = true
      dragX = event.clientX
      dragY = event.clientY
    }
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is a nicety; dragging still works without it.
    }
  }

  function onPointerMove(event: PointerEvent) {
    const rect = rectCache.current
    pointerX = event.clientX - rect.left
    pointerY = event.clientY - rect.top
    const now = performance.now()
    if (pointerActive && lastPointerTime) {
      const dt = Math.max((now - lastPointerTime) / 1000, 1e-3)
      const dx = pointerX - lastPointerX
      const dy = pointerY - lastPointerY
      const speed = Math.hypot(dx, dy) / dt
      pointerSpeed += (speed - pointerSpeed) * 0.35
      if (speed > 1) {
        const inv = 1 / Math.max(Math.hypot(dx, dy), 1e-3)
        shoveX += (dx * inv - shoveX) * 0.4
        shoveY += (dy * inv - shoveY) * 0.4
      }
    }
    lastPointerX = pointerX
    lastPointerY = pointerY
    lastPointerTime = now
    pointerActive = true

    const tracked = pointers.get(event.pointerId)
    if (tracked) {
      tracked.x = event.clientX
      tracked.y = event.clientY
      if (dragging && config.orbit) {
        yaw -= (event.clientX - dragX) * 0.006
        pitch -= (event.clientY - dragY) * 0.005
        dragX = event.clientX
        dragY = event.clientY
      } else if (pointers.size === 2 && config.zoom) {
        const separation = pointerSeparation()
        if (pinchDistance > 0 && separation > 0) {
          orbitDistance = Math.min(
            Math.max((orbitDistance * pinchDistance) / separation, MIN_DISTANCE),
            MAX_DISTANCE,
          )
        }
        pinchDistance = separation
      }
    }
  }

  function onPointerUp(event: PointerEvent) {
    pointers.delete(event.pointerId)
    if (pointers.size < 2) pinchDistance = 0
    if (pointers.size === 0) dragging = false
    try {
      canvas.releasePointerCapture(event.pointerId)
    } catch {
      // Releasing a capture the browser already dropped is harmless.
    }
  }

  function onPointerLeave() {
    pointerActive = false
    pointerSpeed = 0
    lastPointerTime = 0
  }

  function onWheel(event: WheelEvent) {
    if (!config.zoom) return
    event.preventDefault()
    orbitDistance = Math.min(
      Math.max(orbitDistance * Math.exp(event.deltaY * 0.001), MIN_DISTANCE),
      MAX_DISTANCE,
    )
  }

  canvas.addEventListener("pointerdown", onPointerDown)
  canvas.addEventListener("pointermove", onPointerMove, { passive: true })
  canvas.addEventListener("pointerup", onPointerUp)
  canvas.addEventListener("pointercancel", onPointerUp)
  canvas.addEventListener("pointerleave", onPointerLeave, { passive: true })
  canvas.addEventListener("wheel", onWheel, { passive: false })

  const viewObserver =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          inView = entries[entries.length - 1]?.isIntersecting ?? true
          if (inView) startLoop()
          else stopLoop()
        })
      : null
  viewObserver?.observe(canvas)

  applyOptions()
  void loadAsset()
  init()

  return {
    setOptions(next: ParticleObjectRuntimeOptions) {
      if (disposed) return
      let changed = false
      for (const key of Object.keys(next) as (keyof ParticleObjectRuntimeOptions)[]) {
        const value = next[key]
        if (typeof value === "function") continue
        if (config[key] !== value) {
          changed = true
          break
        }
      }
      if (!changed) {
        Object.assign(config, next)
        return
      }

      const previousDistance = config.cameraDistance
      const previousCount = config.count
      Object.assign(config, next)
      if (config.cameraDistance !== previousDistance) {
        orbitDistance = config.cameraDistance
        yaw = BASE_YAW
        pitch = BASE_PITCH
      }
      applyOptions()
      if (config.count !== previousCount) buildCloud()
      void loadAsset()
      if (inView) startLoop()
    },
    resize,
    destroy() {
      if (disposed) return
      disposed = true
      loadToken += 1
      stopLoop()
      rectCache.destroy()
      resizeObserver.disconnect()
      viewObserver?.disconnect()
      motionQuery.removeEventListener("change", onMotionChange)
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointermove", onPointerMove)
      canvas.removeEventListener("pointerup", onPointerUp)
      canvas.removeEventListener("pointercancel", onPointerUp)
      canvas.removeEventListener("pointerleave", onPointerLeave)
      canvas.removeEventListener("wheel", onWheel)
      disposeSlot()
      target?.dispose()
      target = null
      gpu = null
      values = null
      assetImage = null
      builtCount = -1
    },
  }
}

export interface ParticleObjectProps extends ParticleObjectOptions {
  className?: string
  style?: React.CSSProperties
}

const PARTICLE_CANVAS_STYLE: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  display: "block",
  touchAction: "none",
}

export function ParticleObject({ className, style, ...options }: ParticleObjectProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const instanceRef = useRef<ParticleObjectInstance | null>(null)
  const [initialOptions] = useState(options)
  const { data: assetData, error: assetError } = useSWR<ArrayBuffer>(
    options.src || null,
    fetchParticleAsset,
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    instanceRef.current = createParticleObject({ canvas }, initialOptions)
    return () => {
      instanceRef.current?.destroy()
      instanceRef.current = null
    }
  }, [initialOptions])

  useEffect(() => {
    instanceRef.current?.setOptions({ ...options, assetData, assetError })
  }, [options, assetData, assetError])

  return (
    <div className={className} style={{ position: "relative", ...style }}>
      <canvas ref={canvasRef} style={PARTICLE_CANVAS_STYLE} />
    </div>
  )
}

export default ParticleObject

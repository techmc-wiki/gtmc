/// <reference types="@webgpu/types" />

import {
  type Draw,
  draw,
  frame as renderFrame,
  type Geometry,
  geometry,
  type Gpu,
  type SharedUniforms,
  sampler,
  type Surface,
  surface,
  type Texture,
  texture,
  uniforms,
} from "vgpu"

import peelShader from "@/components/canvasui/peel.wgsl"
import { getSharedGpu, onGpuLost } from "@/lib/gpu/shared"

/** A live peel surface. `setOpen` drives the page turn; `dispose` releases the GPU. */
export interface PeelScene {
  setOpen: (opened: boolean) => void
  dispose: () => void
}

interface PeelSceneOptions {
  root: HTMLElement | null
  canvas: HTMLCanvasElement | null
  image: HTMLImageElement | null
  onOpenChange: (opened: boolean) => void
}

type SheetUniforms = {
  uRes: number[]
  uSide: number
  uPeel: number
  uReveal: number
  uCurl: number
  uBow: number
  uFocal: number
  uZone: number
  uBulge: number
  uPointer: number[]
  uShade: number
  uMaxX: number
  uShine: number
  uShineColor: number[]
  uCross: number
  uSpan: number
}

// The peel displaces vertices along the curl, so the sheet needs interior
// samples: a two-triangle quad turns the fold into one straight cut. The winding
// is shared by every cell so back-facing cells are never dropped on a culled
// pipeline.
const SHEET_SEGMENTS = 48
const SHEET_VERTICES = new Float32Array((SHEET_SEGMENTS + 1) ** 2 * 2)
const SHEET_INDICES = new Uint32Array(SHEET_SEGMENTS ** 2 * 6)
{
  let vertex = 0
  for (let row = 0; row <= SHEET_SEGMENTS; row += 1) {
    for (let column = 0; column <= SHEET_SEGMENTS; column += 1) {
      SHEET_VERTICES[vertex] = column / SHEET_SEGMENTS
      SHEET_VERTICES[vertex + 1] = row / SHEET_SEGMENTS
      vertex += 2
    }
  }
  let index = 0
  for (let row = 0; row < SHEET_SEGMENTS; row += 1) {
    for (let column = 0; column < SHEET_SEGMENTS; column += 1) {
      const corner = row * (SHEET_SEGMENTS + 1) + column
      const nextRow = corner + SHEET_SEGMENTS + 1
      SHEET_INDICES.set([corner, corner + 1, nextRow + 1, corner, nextRow + 1, nextRow], index)
      index += 6
    }
  }
}

/**
 * Builds the peel scene around an already-rendered root/canvas/image triplet,
 * where `root` sits inside the button that owns the interaction. Returns null
 * when the markup is incomplete; otherwise the plain image stays complete until
 * the GPU texture is ready, and remains the fallback when the GPU is unavailable.
 */
export function createPeelScene(options: PeelSceneOptions): PeelScene | null {
  const { canvas: canvasEl, image: imageEl, root: rootEl, onOpenChange } = options
  const button = rootEl?.closest("button")
  if (!rootEl || !canvasEl || !imageEl || !button) return null

  const root: HTMLElement = rootEl
  const canvas: HTMLCanvasElement = canvasEl
  const image: HTMLImageElement = imageEl
  const target: HTMLButtonElement = button
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)")

  let gpu: Gpu | undefined
  let sheetSurface: Surface | undefined
  let sheetUniforms: SharedUniforms<SheetUniforms> | undefined
  let quadGeometry: Geometry | undefined
  let sheetDraw: Draw | undefined
  let contentTexture: Texture | undefined
  let contentSampler: GPUSampler | undefined
  let releaseLost: (() => void) | undefined

  let width = 1
  let height = 1
  let ready = false
  let visible = true
  let disposed = false
  let contextLost = false
  let unavailable = false
  let initializing = false
  let uploading = false
  let frameId = 0
  let previous = 0
  let amount = 0
  let desired = 0
  let pinned = false
  let pointerX = 10000
  let pointerY = 0
  const pointer = { x: 10000, y: 0 }
  let touch: {
    id: number
    x: number
    amount: number
    dragging: boolean
  } | null = null
  let suppressClickUntil = 0

  function render() {
    const activeGpu = gpu
    const activeSurface = sheetSurface
    const activeDraw = sheetDraw
    if (disposed || contextLost || !activeGpu || !activeSurface || !activeDraw) return
    renderFrame(activeGpu, (frame) => {
      frame.pass(activeSurface, activeDraw)
    })
  }

  function tick(now: number) {
    frameId = 0
    if (disposed || !ready || !visible || document.hidden || contextLost) return
    const delta = Math.min((now - previous) / 1000, 0.05)
    previous = now
    amount += (desired - amount) * (1 - Math.exp(-delta / 0.18))
    const follow = 1 - Math.exp(-delta / 0.1)
    pointerX += (pointer.x - pointerX) * follow
    pointerY += (pointer.y - pointerY) * follow
    const settled =
      Math.abs(desired - amount) < 0.0005 &&
      Math.hypot(pointer.x - pointerX, pointer.y - pointerY) < 0.1
    if (settled) {
      amount = desired
      pointerX = pointer.x
      pointerY = pointer.y
    }
    sheetUniforms?.set({ uPeel: amount, uPointer: [pointerX, pointerY] })
    render()
    if (!settled) frameId = requestAnimationFrame(tick)
  }

  function wake() {
    if (disposed) return
    if (!gpu) {
      if (!initializing && !unavailable) void startGpu()
      return
    }
    if (contextLost || frameId || !ready || !visible || document.hidden) return
    previous = performance.now()
    frameId = requestAnimationFrame(tick)
  }

  function applySize() {
    width = root.clientWidth
    height = root.clientHeight
    sheetUniforms?.set({
      uRes: [width, height],
      uReveal: width * 0.57,
      uCurl: width * 0.13,
      uBow: height * 0.045,
      uZone: width * 0.7,
      uBulge: width * 0.07,
      uCross: height,
      uSpan: width,
    })
  }

  function resize() {
    applySize()
    wake()
  }

  function releaseResources() {
    ready = false
    releaseLost?.()
    releaseLost = undefined
    sheetDraw?.dispose()
    sheetDraw = undefined
    quadGeometry?.destroy()
    quadGeometry = undefined
    contentTexture?.dispose()
    contentTexture = undefined
    sheetUniforms = undefined
    sheetSurface?.dispose()
    sheetSurface = undefined
    contentSampler = undefined
  }

  function loseDevice() {
    if (disposed) return
    cancelAnimationFrame(frameId)
    frameId = 0
    contextLost = true
    unavailable = false
    root.dataset.peelReady = "false"
    releaseResources()
    gpu = undefined
  }

  function buildScene(activeGpu: Gpu): boolean {
    try {
      sheetSurface = surface(activeGpu, canvas, {
        alphaMode: "premultiplied",
        clearColor: [0, 0, 0, 0],
        depth: false,
        dpr: [1, 2],
      })
      sheetUniforms = uniforms<SheetUniforms>(activeGpu, {
        uRes: [1, 1],
        uSide: 1,
        uPeel: 0,
        uReveal: 0,
        uCurl: 0,
        uBow: 0,
        uFocal: 1600,
        uZone: 0,
        uBulge: 0,
        uPointer: [10000, 0],
        uShade: 0.65,
        uMaxX: 1,
        uShine: 0.18,
        uShineColor: [1, 1, 1],
        uCross: 0,
        uSpan: 0,
      })
      quadGeometry = geometry(activeGpu, {
        buffers: [{ data: SHEET_VERTICES, attributes: { grid: "float32x2" }, stride: 8 }],
        indices: SHEET_INDICES,
      })
      contentSampler = sampler(activeGpu, { magFilter: "linear", minFilter: "linear" })
      return true
    } catch {
      releaseResources()
      return false
    }
  }

  async function startGpu() {
    if (disposed || initializing || gpu) return
    initializing = true
    try {
      const next = await getSharedGpu()
      if (disposed) return
      gpu = next
      releaseLost = onGpuLost((_info, lost) => {
        if (lost === next) loseDevice()
      })
      if (!buildScene(next)) {
        gpu = undefined
        unavailable = true
        return
      }
      contextLost = false
      resize()
      if (image.complete) await load()
    } catch {
      unavailable = true
    } finally {
      initializing = false
    }
  }

  async function load() {
    const activeGpu = gpu
    if (disposed || !activeGpu || !sheetSurface || !quadGeometry || !sheetUniforms) return
    if (!image.naturalWidth || uploading) return
    uploading = true
    let bitmap: ImageBitmap | undefined
    let uploaded: Texture | undefined
    try {
      const decoded = await createImageBitmap(image, { premultiplyAlpha: "none" })
      bitmap = decoded
      if (disposed || gpu !== activeGpu || !contentSampler) {
        decoded.close()
        return
      }
      const size: [number, number] = [decoded.width, decoded.height]
      uploaded = texture(activeGpu, {
        kind: "2d",
        size,
        format: "rgba8unorm",
        // copyExternalImageToTexture requires COPY_DST and RENDER_ATTACHMENT.
        usage: ["texture_binding", "copy_dst", "render_attachment"],
      })
      activeGpu.gpu.queue.copyExternalImageToTexture(
        { source: decoded },
        { texture: uploaded.gpu },
        size,
      )
      void activeGpu.gpu.queue.onSubmittedWorkDone().then(
        () => decoded.close(),
        () => decoded.close(),
      )

      const currentGeometry = quadGeometry
      const currentUniforms = sheetUniforms
      const currentSampler = contentSampler
      if (
        disposed ||
        gpu !== activeGpu ||
        !currentGeometry ||
        !currentUniforms ||
        !currentSampler
      ) {
        uploaded.dispose()
        return
      }
      const stale = contentTexture
      contentTexture = uploaded
      if (sheetDraw) {
        sheetDraw.set({ uContent: uploaded, uContentSampler: currentSampler })
        stale?.dispose()
      } else {
        sheetDraw = draw(activeGpu, {
          shader: peelShader,
          geometry: currentGeometry,
          cull: "none",
          blend: "premultiplied",
          depth: false,
          set: {
            sheet: currentUniforms,
            uContent: uploaded,
            uContentSampler: currentSampler,
          },
        })
      }

      resize()
      render()
      ready = true
      root.dataset.peelReady = String(!motion.matches)
      wake()
    } catch {
      bitmap?.close()
      if (uploaded && uploaded !== contentTexture) uploaded.dispose()
    } finally {
      uploading = false
    }
  }

  function setOpen(open: boolean) {
    pinned = open
    desired = open ? 1 : 0
    pointer.x = width * 0.05
    pointer.y = height * 0.55
    if (motion.matches) {
      // An immediate page swap keeps the preview available without motion.
      return
    }
    wake()
  }

  function down(event: PointerEvent) {
    if (event.pointerType !== "touch") return
    touch = { id: event.pointerId, x: event.clientX, amount, dragging: false }
  }

  function move(event: PointerEvent) {
    const rect = root.getBoundingClientRect()
    if (event.pointerType === "touch") {
      if (!touch || event.pointerId !== touch.id || motion.matches) return
      const dx = touch.x - event.clientX
      if (Math.abs(dx) < 8 && !touch.dragging) return
      touch.dragging = true
      target.setPointerCapture(event.pointerId)
      desired = Math.max(0, Math.min(1, touch.amount + dx / (width * 0.65)))
      pointer.x = width * (1 - desired)
      pointer.y = event.clientY - rect.top
    } else {
      if (motion.matches || pinned) return
      const distance = Math.max(0, rect.right - event.clientX)
      pointer.x = distance
      pointer.y = event.clientY - rect.top
      desired = Math.max(0, Math.min(1, 1 - distance / (width * 0.85)))
    }
    wake()
  }

  function up(event: PointerEvent) {
    if (!touch || event.pointerId !== touch.id) return
    if (touch.dragging) {
      suppressClickUntil = performance.now() + 500
      onOpenChange(desired >= 0.5)
      desired = desired >= 0.5 ? 1 : 0
    }
    touch = null
    wake()
  }

  function cancel() {
    touch = null
    desired = pinned ? 1 : 0
    wake()
  }

  function click(event: MouseEvent) {
    if (event.detail > 0 && performance.now() < suppressClickUntil) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  function leave() {
    if (touch) return
    desired = pinned ? 1 : 0
    wake()
  }

  function motionChange() {
    root.dataset.peelReady = String(ready && !motion.matches && !contextLost)
    amount = desired = pinned ? 1 : 0
    sheetUniforms?.set({ uPeel: amount })
    wake()
  }

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(root)
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    wake()
  })
  intersection.observe(root)
  image.addEventListener("load", load)
  target.addEventListener("pointermove", move, { passive: true })
  target.addEventListener("pointerleave", leave)
  target.addEventListener("pointerdown", down)
  target.addEventListener("pointerup", up)
  target.addEventListener("pointercancel", cancel)
  target.addEventListener("click", click, true)
  motion.addEventListener("change", motionChange)
  document.addEventListener("visibilitychange", wake)
  void startGpu()

  return {
    setOpen,
    dispose() {
      disposed = true
      cancelAnimationFrame(frameId)
      frameId = 0
      root.dataset.peelReady = "false"
      resizeObserver.disconnect()
      intersection.disconnect()
      image.removeEventListener("load", load)
      target.removeEventListener("pointermove", move)
      target.removeEventListener("pointerleave", leave)
      target.removeEventListener("pointerdown", down)
      target.removeEventListener("pointerup", up)
      target.removeEventListener("pointercancel", cancel)
      target.removeEventListener("click", click, true)
      motion.removeEventListener("change", motionChange)
      document.removeEventListener("visibilitychange", wake)
      releaseResources()
      gpu = undefined
    },
  }
}

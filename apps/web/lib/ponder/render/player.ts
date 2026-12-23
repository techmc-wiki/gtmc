import {
  type CameraView,
  computeCamera,
  computeOverlay,
  createScene,
  IDENTITY_VIEW,
  type OverlaySnapshot,
  type PonderResources,
  type PonderScene,
  type PonderStoryBoard,
  resolveText,
  type StructureTemplate,
} from "@gtmc/ponder"
import { type Frame, type FrameLoopHandle, frameLoop, type Gpu, type Texture } from "vgpu"

import { onGpuLost } from "@/lib/gpu/shared"

import { PonderRenderer } from "./renderer"

const TICK_MS = 50
const MAX_DELTA_MS = 250
const MAX_CACHED_SCENES = 12
const EMPTY_OVERLAY: OverlaySnapshot = { texts: [], inputs: [] }

export interface PonderPlayerOptions {
  canvas: HTMLCanvasElement
  storyBoards: readonly PonderStoryBoard[]
  templates: readonly StructureTemplate[]
  /** Vanilla resources, which scenes read block properties and particle sprites from. */
  resources: PonderResources
  /** Resources the renderer builds meshes with, matching `gpuAssets.texture`. */
  drawResources: PonderResources
  gpuAssets: { gpu: Gpu; texture: Texture; sampler: GPUSampler }
  locale: string
}

export interface PonderPlayerSnapshot {
  readonly status: "ready" | "device-lost"
  readonly playing: boolean
  readonly finished: boolean
  readonly time: number
  readonly totalTime: number
  readonly keyframes: readonly number[]
  readonly index: number
  readonly count: number
  readonly title: string
  readonly component: string | null
  readonly overlay: OverlaySnapshot
  /** The reader's camera; see `PonderPlayer.setView`. */
  readonly view: CameraView
}

function equalOverlay(a: OverlaySnapshot, b: OverlaySnapshot): boolean {
  if (a === b) return true
  if (a.texts.length !== b.texts.length || a.inputs.length !== b.inputs.length) return false

  return (
    a.texts.every((text, i) => {
      const other = b.texts[i]
      const { box, connector } = text
      return (
        text.key === other.key &&
        text.text === other.text &&
        text.color === other.color &&
        text.opacity === other.opacity &&
        box.left === other.box.left &&
        box.top === other.box.top &&
        box.maxWidth === other.box.maxWidth &&
        (connector === other.connector ||
          (connector !== null &&
            other.connector !== null &&
            connector.x === other.connector.x &&
            connector.y === other.connector.y &&
            connector.length === other.connector.length))
      )
    }) &&
    a.inputs.every((input, i) => {
      const other = b.inputs[i]
      return (
        input.key === other.key &&
        input.x === other.x &&
        input.y === other.y &&
        input.opacity === other.opacity &&
        input.pointing === other.pointing &&
        input.item === other.item &&
        input.action === other.action &&
        input.modifier === other.modifier
      )
    })
  )
}

export class PonderPlayer {
  readonly renderer: PonderRenderer
  readonly #options: PonderPlayerOptions
  readonly #storyBoards: PonderStoryBoard[]
  readonly #templates: StructureTemplate[]
  readonly #scenes = new Map<number, PonderScene>()
  readonly #listeners = new Set<() => void>()
  readonly #unsubscribeLoss: () => void
  #scene: PonderScene
  #snapshot: PonderPlayerSnapshot
  #index = 0
  #playing = false
  #status: PonderPlayerSnapshot["status"] = "ready"
  #loop: FrameLoopHandle | undefined
  #lastTime: number | undefined
  #acc = 0
  #speed = 1
  #partialTick = 1
  #dirty = true
  #cssWidth = 0
  #cssHeight = 0
  #pixelWidth = 0
  #pixelHeight = 0
  #disposed = false
  #view: CameraView = IDENTITY_VIEW

  constructor(options: PonderPlayerOptions) {
    this.#options = options
    const { canvas, drawResources, gpuAssets, storyBoards, templates, locale } = options
    this.#storyBoards = [...storyBoards]
    this.#templates = [...templates]
    this.#scene = this.#getScene(0)
    this.#scene.begin()
    this.#snapshot = {
      status: this.#status,
      playing: false,
      finished: this.#scene.finished,
      time: this.#scene.currentTime,
      totalTime: this.#scene.totalTime,
      keyframes: [...this.#scene.keyframes],
      index: 0,
      count: this.#storyBoards.length,
      title: resolveText(this.#scene.title, locale),
      component: this.#storyBoards[0].component ?? null,
      overlay: EMPTY_OVERLAY,
      view: this.#view,
    }
    this.renderer = new PonderRenderer(
      gpuAssets.gpu,
      canvas,
      gpuAssets.texture,
      gpuAssets.sampler,
      drawResources,
    )
    this.#unsubscribeLoss = onGpuLost((_info, gpu) => {
      if (gpu !== gpuAssets.gpu) return
      this.#stopLoop()
      this.#playing = false
      this.#status = "device-lost"
      this.#publish(EMPTY_OVERLAY)
    })
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly getSnapshot = (): PonderPlayerSnapshot => this.#snapshot

  getScene(): PonderScene {
    return this.#scene
  }

  /** The device this player draws with; its textures must come from the same one. */
  get gpu(): Gpu {
    return this.#options.gpuAssets.gpu
  }

  /** Changes how blocks look. Scenes keep the resources they were created with. */
  setTextures(texture: Texture, resources: PonderResources): void {
    this.renderer.setTextures(texture, resources)
    this.invalidate()
  }

  /** Forces the next frame to redraw, for changes made to a paused scene. */
  invalidate(): void {
    this.#dirty = true
  }

  /** Sets the reader's camera; it persists across scenes until set again. */
  setView(view: CameraView): void {
    this.#view = view
    this.#dirty = true
    this.#publish(this.#snapshot.overlay)
  }

  addScene(storyBoard: PonderStoryBoard, template: StructureTemplate): number {
    this.#storyBoards.push(storyBoard)
    this.#templates.push(template)
    this.#publish(this.#snapshot.overlay)
    return this.#storyBoards.length - 1
  }

  /** Updates an inactive slot without retaining its old storyboard, template or scene. */
  replaceInactiveScene(
    index: number,
    storyBoard: PonderStoryBoard,
    template: StructureTemplate,
  ): void {
    this.#storyBoards[index] = storyBoard
    this.#templates[index] = template
    this.#scenes.delete(index)
  }

  setIndex(index: number, options?: { keepCamera?: boolean }): void {
    if (index === this.#index || index < 0 || index >= this.#storyBoards.length) return
    // A new scene begins at the authored camera; carry the current view over when
    // a run continues into the next branch.
    const camera = options?.keepCamera
      ? { x: this.#scene.xRotation.get(1), y: this.#scene.yRotation.get(1) }
      : null
    this.#scene = this.#getScene(index)
    this.#scene.begin()
    if (camera) {
      this.#scene.xRotation.startWithValue(camera.x)
      this.#scene.yRotation.startWithValue(camera.y)
    }
    this.#index = index
    this.#playing = false
    this.#resetInterpolation()
    this.#publish(EMPTY_OVERLAY)
  }

  play(): void {
    if (this.#playing || this.#status !== "ready" || this.#disposed) return
    if (this.#scene.finished) {
      this.#scene.begin()
      this.#resetInterpolation()
    }
    this.#playing = true
    this.#lastTime = undefined
    this.#publish(this.#snapshot.overlay)
  }

  /** Scales scene time against wall time; `1` plays one scene tick per 50 ms. */
  setSpeed(speed: number): void {
    this.#speed = speed
  }

  pause(): void {
    if (!this.#playing) return
    this.#playing = false
    this.#publish(this.#snapshot.overlay)
  }

  seek(tick: number): void {
    this.#scene.seekToTime(Math.max(0, Math.min(Math.round(tick), this.#scene.totalTime)))
    if (this.#scene.finished && this.#scene.currentTime >= this.#scene.totalTime) {
      this.#playing = false
    }
    this.#resetInterpolation()
    this.#publish(this.#snapshot.overlay)
  }

  setVisible(visible: boolean): void {
    if (!visible) {
      this.#stopLoop()
    } else if (!this.#loop && !this.#disposed && this.#status === "ready") {
      this.#dirty = true
      this.#loop = frameLoop(this.#options.gpuAssets.gpu, (frame) => this.#render(frame))
    }
  }

  dispose(): void {
    if (this.#disposed) return
    this.#disposed = true
    this.#stopLoop()
    this.#unsubscribeLoss()
    this.#listeners.clear()
    this.#scenes.clear()
    this.renderer.dispose()
  }

  #getScene(index: number): PonderScene {
    const cached = this.#scenes.get(index)
    if (cached) {
      // Re-insert so Map iteration order tracks recency.
      this.#scenes.delete(index)
      this.#scenes.set(index, cached)
      return cached
    }
    const scene = createScene(
      this.#storyBoards[index],
      this.#templates[index],
      this.#options.resources,
    )
    this.#scenes.set(index, scene)
    this.#evictScenes()
    return scene
  }

  #evictScenes(): void {
    while (this.#scenes.size > MAX_CACHED_SCENES) {
      let evicted = false
      for (const [index, scene] of this.#scenes) {
        if (scene === this.#scene) continue
        this.#scenes.delete(index)
        evicted = true
        break
      }
      if (!evicted) break
    }
  }

  #resetInterpolation(): void {
    this.#lastTime = undefined
    this.#acc = 0
    this.#partialTick = 1
    this.#dirty = true
  }

  #stopLoop(): void {
    this.#loop?.stop()
    this.#loop = undefined
    this.#lastTime = undefined
  }

  #render(frame: Frame): void {
    const now = performance.now()
    const delta = Math.min(now - (this.#lastTime ?? now), MAX_DELTA_MS)
    this.#lastTime = now
    if (this.#playing) {
      this.#acc += (delta / TICK_MS) * this.#speed
      let advanced = false
      while (this.#acc >= 1) {
        this.#scene.tick()
        advanced = true
        this.#acc -= 1
        this.#dirty = true
        if (this.#scene.finished && this.#scene.currentTime >= this.#scene.totalTime) {
          this.#playing = false
          this.#acc = 0
          break
        }
      }
      const pt = this.#playing && (advanced || this.#partialTick !== 1) ? this.#acc : 1
      if (pt !== this.#partialTick) {
        this.#partialTick = pt
        this.#dirty = true
      }
    }

    const { canvas, locale } = this.#options
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width <= 0 || height <= 0) {
      this.#publish(EMPTY_OVERLAY, true)
      return
    }
    if (
      !this.#dirty &&
      width === this.#cssWidth &&
      height === this.#cssHeight &&
      canvas.width === this.#pixelWidth &&
      canvas.height === this.#pixelHeight
    ) {
      return
    }

    const camera = computeCamera(this.#scene, width, height, this.#partialTick, this.#view)
    this.renderer.encode(frame, this.#scene, camera, this.#partialTick)
    this.#cssWidth = width
    this.#cssHeight = height
    this.#pixelWidth = canvas.width
    this.#pixelHeight = canvas.height
    this.#dirty = false
    this.#publish(
      computeOverlay(this.#scene, camera, { width, height }, this.#partialTick, locale),
      true,
    )
  }

  #publish(overlay: OverlaySnapshot, inFrame = false): void {
    const previous = this.#snapshot
    const { finished, currentTime: time, totalTime, keyframes } = this.#scene
    const sameOverlay = equalOverlay(previous.overlay, overlay)
    const sameKeyframes =
      previous.keyframes.length === keyframes.length &&
      previous.keyframes.every((value, i) => value === keyframes[i])
    if (
      previous.status === this.#status &&
      previous.playing === this.#playing &&
      previous.finished === finished &&
      previous.time === time &&
      previous.totalTime === totalTime &&
      previous.index === this.#index &&
      previous.count === this.#storyBoards.length &&
      sameKeyframes &&
      sameOverlay &&
      previous.view === this.#view
    ) {
      return
    }

    const indexChanged = previous.index !== this.#index
    this.#snapshot = {
      status: this.#status,
      playing: this.#playing,
      finished,
      time,
      totalTime,
      keyframes: sameKeyframes ? previous.keyframes : [...keyframes],
      index: this.#index,
      count: this.#storyBoards.length,
      title: indexChanged ? resolveText(this.#scene.title, this.#options.locale) : previous.title,
      component: indexChanged
        ? (this.#storyBoards[this.#index].component ?? null)
        : previous.component,
      overlay: sameOverlay ? previous.overlay : overlay,
      view: this.#view,
    }
    // An item icon mounted by a listener opens its own frame; wait for this frame to submit.
    if (inFrame) queueMicrotask(this.#notify)
    else this.#notify()
  }

  readonly #notify = (): void => {
    for (const listener of this.#listeners) listener()
  }
}

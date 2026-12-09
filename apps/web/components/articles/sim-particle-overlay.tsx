"use client"

import { noteColor } from "@gtmc/microtiming/ponder"
import type { Core, Effect, Pos } from "@gtmc/microtiming/wire"
import { computeCamera, type CameraView, type PonderScene, type SceneCamera } from "@gtmc/ponder"
import { type ReactElement, useEffect, useRef } from "react"

/** How long a spawned note particle stays on screen. */
const SPRITE_LIFE_MS = 600
/** Radius of a particle in CSS pixels. */
const SPRITE_RADIUS = 3
/** Upward drift of a particle over its lifetime, in CSS pixels. */
const SPRITE_DRIFT = 10

interface Sprite {
  readonly pos: Pos
  readonly color: string
  readonly born: number
}

export interface SimParticleOverlayProps {
  /** The Ponder WebGPU canvas to align with. */
  canvas: HTMLCanvasElement | null
  scene: PonderScene | null
  view: CameraView
  core: Core | null
  mode: "tick" | "event"
  /** Tick index in tick mode, write count in event mode; `-1` when no run is active. */
  position: number
  boundsMin: Pos
}

/**
 * Collects the effects crossed by a forward move from `previous` to
 * `position`.
 *
 * Tick mode: tick 0 is the source state, and tick `k` is reached once
 * `frames[k - 1]` has been applied. Event mode: the entry writes come first,
 * then each frame's writes, and a frame spawns when its cumulative write count
 * falls in `(previous, position]`.
 */
function effectsInRange(
  core: Core,
  mode: SimParticleOverlayProps["mode"],
  previous: number,
  position: number,
): Effect[] {
  const effects: Effect[] = []
  if (previous < 0) effects.push(...core.entryFrame.effects)

  if (mode === "tick") {
    const start = Math.max(previous, 0)
    for (let index = start; index < position && index < core.frames.length; index += 1) {
      const frame = core.frames[index]
      if (frame) effects.push(...frame.effects)
    }
    return effects
  }

  let cursor = core.entryFrame.writes.length
  for (const frame of core.frames) {
    cursor += frame.writes.length
    if (cursor > previous && cursor <= position) effects.push(...frame.effects)
  }
  return effects
}

function clearOverlay(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext("2d")
  if (!context) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
}

/**
 * Draws note-block particles for the active simulator run above the Ponder
 * canvas. The overlay owns its canvas pixels and never re-renders the player;
 * every animated value lives in a ref.
 */
export function SimParticleOverlay({
  canvas,
  scene,
  view,
  core,
  mode,
  position,
  boundsMin,
}: SimParticleOverlayProps): ReactElement {
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const spritesRef = useRef<Sprite[]>([])
  const rafRef = useRef(0)
  const startLoopRef = useRef<() => void>(() => {})
  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 })

  const previousRef = useRef(position)
  const modeRef = useRef(mode)
  const coreRef = useRef(core)
  const sceneRef = useRef(scene)
  const viewRef = useRef(view)
  useEffect(() => {
    viewRef.current = view
  }, [view])

  // The animation loop only reads refs, so it is installed once.
  useEffect(() => {
    const draw = (now: number): void => {
      rafRef.current = 0
      const overlay = overlayRef.current
      const currentScene = sceneRef.current
      if (!overlay || !currentScene) return
      const context = overlay.getContext("2d")
      if (!context) return

      const { width, height, dpr } = sizeRef.current
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)

      const alive: Sprite[] = []
      let camera: SceneCamera | undefined
      for (const sprite of spritesRef.current) {
        const age = now - sprite.born
        if (age < 0 || age >= SPRITE_LIFE_MS) continue
        alive.push(sprite)

        camera ??= computeCamera(currentScene, width, height, 1, viewRef.current)
        const [x, y] = camera.sceneToScreen(sprite.pos)
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        const progress = age / SPRITE_LIFE_MS
        context.globalAlpha = 1 - progress
        context.fillStyle = sprite.color
        context.beginPath()
        context.arc(x, y - SPRITE_DRIFT * progress, SPRITE_RADIUS, 0, Math.PI * 2)
        context.fill()
      }
      context.globalAlpha = 1
      spritesRef.current = alive

      if (alive.length > 0) rafRef.current = requestAnimationFrame(draw)
    }

    startLoopRef.current = () => {
      if (rafRef.current === 0) rafRef.current = requestAnimationFrame(draw)
    }

    return () => {
      if (rafRef.current !== 0) cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      spritesRef.current = []
      startLoopRef.current = () => {}
    }
  }, [])

  // Track the Ponder canvas's CSS box and mirror it into the overlay pixels.
  useEffect(() => {
    const overlay = overlayRef.current
    if (!canvas || !overlay) return

    const measure = (): void => {
      const rect = canvas.getBoundingClientRect()
      const anchor = overlay.offsetParent
      const base = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : null
      const width = Math.max(0, rect.width)
      const height = Math.max(0, rect.height)
      const dpr = Math.max(1, window.devicePixelRatio || 1)

      overlay.style.left = `${rect.left - (base?.left ?? 0)}px`
      overlay.style.top = `${rect.top - (base?.top ?? 0)}px`
      overlay.style.width = `${width}px`
      overlay.style.height = `${height}px`

      const pixelWidth = Math.max(1, Math.round(width * dpr))
      const pixelHeight = Math.max(1, Math.round(height * dpr))
      if (overlay.width !== pixelWidth) overlay.width = pixelWidth
      if (overlay.height !== pixelHeight) overlay.height = pixelHeight
      sizeRef.current = { width, height, dpr }
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    window.addEventListener("resize", measure, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [canvas])

  // Spawn particles for forward advances; reset on seeks and context changes.
  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) return

    if (!canvas) {
      spritesRef.current = []
      previousRef.current = position
      clearOverlay(overlay)
      return
    }

    const restarted =
      coreRef.current !== core || sceneRef.current !== scene || modeRef.current !== mode
    modeRef.current = mode
    coreRef.current = core
    sceneRef.current = scene

    if (!scene || !core) {
      spritesRef.current = []
      previousRef.current = position
      clearOverlay(overlay)
      return
    }

    if (restarted) {
      spritesRef.current = []
      previousRef.current = position
      clearOverlay(overlay)
      return
    }

    const previous = previousRef.current
    previousRef.current = position

    if (position < 0) {
      spritesRef.current = []
      clearOverlay(overlay)
      return
    }
    if (position <= previous) return

    const effects = effectsInRange(core, mode, previous, position)
    if (effects.length === 0) return

    const now = performance.now()
    for (const effect of effects) {
      spritesRef.current.push({
        pos: [
          effect.pos[0] - boundsMin[0],
          effect.pos[1] - boundsMin[1],
          effect.pos[2] - boundsMin[2],
        ],
        color: noteColor(effect.note),
        born: now,
      })
    }

    if (spritesRef.current.length > 0) startLoopRef.current()
  }, [canvas, scene, core, mode, position, boundsMin])

  return (
    <canvas
      ref={overlayRef}
      aria-hidden
      className="pointer-events-none absolute"
      style={{ left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    />
  )
}

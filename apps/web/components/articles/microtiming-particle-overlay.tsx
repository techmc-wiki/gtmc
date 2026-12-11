"use client"

import { noteColor } from "@gtmc/microtiming/ponder"
import type { Core, Effect, Pos } from "@gtmc/microtiming/wire"
import { computeCamera, type CameraView, type PonderScene, type SceneCamera } from "@gtmc/ponder"
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef } from "react"
import { createPortal } from "react-dom"

import { OVERLAY_CLASS, useMirroredCanvas } from "./use-mirrored-canvas"

/** How long a spawned note particle stays on screen. */
const SPRITE_LIFE_MS = 600
/** Radius of a particle in CSS pixels. */
const SPRITE_RADIUS = 3
/** Upward drift of a particle over its lifetime, in CSS pixels. */
const SPRITE_DRIFT = 10

type Sprite = { readonly pos: Pos; readonly color: string; readonly born: number }

export interface MicrotimingParticleHandle {
  spawn(effects: readonly Effect[]): void
  clear(): void
}

export interface MicrotimingParticleOverlayProps {
  /** The Ponder WebGPU canvas to align with. */
  canvas: HTMLCanvasElement | null
  scene: PonderScene | null
  view: CameraView
  core: Core | null
  /** Cumulative write count the step reached; `-1` when no run is active. */
  position: number
  boundsMin: Pos
  live?: Ref<MicrotimingParticleHandle>
}

type ParticleState = Omit<MicrotimingParticleOverlayProps, "canvas" | "live"> & {
  sprites: Sprite[]
  previous: number
}

type SpawnInput = Omit<MicrotimingParticleOverlayProps, "canvas" | "live"> & { now: number }

type SpriteStep = { sprites: Sprite[]; reset: boolean }

/**
 * Effects crossed by a move from `previous` to `position`: each frame's
 * cumulative write count, so a frame spawns when it falls in `(previous, position]`.
 */
function effectsInRange(core: Core, previous: number, position: number): Effect[] {
  const effects: Effect[] = []
  if (previous < 0) effects.push(...core.entryFrame.effects)

  let cursor = core.entryFrame.writes.length
  for (const frame of core.frames) {
    cursor += frame.writes.length
    if (cursor > previous && cursor <= position) effects.push(...frame.effects)
  }
  return effects
}

/**
 * The particle machine: a new scene or core resets the run, a backward
 * or equal position spawns nothing, and a forward move spawns the effects it
 * crossed.
 */
function spawnSprites(state: ParticleState, input: SpawnInput): SpriteStep {
  const { scene, core, position } = input
  const restarted = scene !== state.scene || core !== state.core
  if (restarted || !scene || !core || position < 0) return { sprites: [], reset: true }
  if (position <= state.previous) return { sprites: state.sprites, reset: false }

  const effects = effectsInRange(core, state.previous, position)
  if (effects.length === 0) return { sprites: state.sprites, reset: false }

  return {
    sprites: [...state.sprites, ...spritesOf(effects, input.boundsMin, input.now)],
    reset: false,
  }
}

function spritesOf(effects: readonly Effect[], boundsMin: Pos, now: number): Sprite[] {
  return effects.map((effect) => ({
    pos: [effect.pos[0] - boundsMin[0], effect.pos[1] - boundsMin[1], effect.pos[2] - boundsMin[2]],
    color: noteColor(effect.note),
    born: now,
  }))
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
export function MicrotimingParticleOverlay({
  canvas,
  scene,
  view,
  core,
  position,
  boundsMin,
  live,
}: MicrotimingParticleOverlayProps): ReactNode {
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const rafRef = useRef(0)
  const startLoopRef = useRef<() => void>(() => {})
  const sizeRef = useMirroredCanvas(canvas, overlayRef, startLoopRef)
  const stateRef = useRef<ParticleState>({
    sprites: [],
    scene,
    view,
    core,
    position,
    boundsMin,
    previous: position,
  })

  useImperativeHandle(
    live,
    () => ({
      spawn(effects) {
        if (effects.length === 0) return
        const state = stateRef.current
        state.sprites.push(...spritesOf(effects, state.boundsMin, performance.now()))
        startLoopRef.current()
      },
      clear() {
        stateRef.current.sprites.length = 0
        if (overlayRef.current) clearOverlay(overlayRef.current)
      },
    }),
    [],
  )

  // The animation loop only reads the state ref, so it is installed once.
  useEffect(() => {
    const draw = (now: number): void => {
      rafRef.current = 0
      const overlay = overlayRef.current
      const state = stateRef.current
      const currentScene = state.scene
      if (!overlay || !currentScene) return
      const context = overlay.getContext("2d")
      if (!context) return

      const { width, height, dpr } = sizeRef.current
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)

      const alive: Sprite[] = []
      let camera: SceneCamera | undefined
      for (const sprite of state.sprites) {
        const age = now - sprite.born
        if (age < 0 || age >= SPRITE_LIFE_MS) continue
        alive.push(sprite)

        camera ??= computeCamera(currentScene, width, height, 1, state.view)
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
      state.sprites = alive

      if (alive.length > 0) rafRef.current = requestAnimationFrame(draw)
    }

    startLoopRef.current = () => {
      if (rafRef.current === 0) rafRef.current = requestAnimationFrame(draw)
    }

    return () => {
      if (rafRef.current !== 0) cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      startLoopRef.current = () => {}
    }
  }, [sizeRef])

  // Advance the spawn machine for forward moves; seek and context changes reset.
  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) return
    const state = stateRef.current

    if (!canvas) {
      stateRef.current = { ...state, sprites: [], previous: position }
      clearOverlay(overlay)
      return
    }

    if (live) {
      stateRef.current = { ...state, scene, view, boundsMin }
      return
    }
    const { sprites, reset } = spawnSprites(state, {
      scene,
      view,
      core,
      position,
      boundsMin,
      now: performance.now(),
    })
    stateRef.current = { sprites, scene, view, core, position, boundsMin, previous: position }
    if (reset) clearOverlay(overlay)
    else if (sprites !== state.sprites) startLoopRef.current()
  }, [canvas, scene, core, view, position, boundsMin, live])

  const host = canvas?.parentElement
  return host
    ? createPortal(<canvas ref={overlayRef} aria-hidden className={OVERLAY_CLASS} />, host)
    : null
}

"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { computeCamera, type CameraView, type PonderScene, type SceneCamera } from "@gtmc/ponder"
import { type ReactNode, useEffect, useRef } from "react"
import { createPortal } from "react-dom"

import { type Hint, type HintKind, type HintLabels, STACK_HINTS } from "@/lib/ponder/sim/hints"
import { LOG_KIND_COLORS } from "@/lib/ponder/sim/log"
import { convexHull, CUBE_EDGES } from "@/lib/ponder/sim/outline"

import { OVERLAY_CLASS, useMirroredCanvas } from "./use-mirrored-canvas"

const POP_IN_MS = 160
const POP_HOLD_MS = 900
const POP_OUT_MS = 400
const POP_LIFE_MS = POP_IN_MS + POP_HOLD_MS + POP_OUT_MS
/** Upward slide of a chip while it pops in, in CSS pixels. */
const POP_RISE = 6
/** A stack hint stays a bit see-through so the blocks under it stay readable. */
const STACK_ALPHA = 0.72
/** Edge of the cube marking an update core, in blocks, centred in the block. */
const CORE_SIZE = 0.38
const CORE_GLOW = 10
/** One frame of a busy game tick spawns at most this many chips. */
const MAX_POPS = 24
const CHIP_FONT = "500 11px ui-sans-serif, system-ui, sans-serif"
const CHIP_HEIGHT = 18
const CHIP_PAD_X = 6
const CHIP_GAP = 3
const CHIP_LIFT = 6
const MAX_DETAIL = 40

const COLORS: Record<HintKind, string> = {
  tileTickAdd: LOG_KIND_COLORS.tick,
  tileTickRun: LOG_KIND_COLORS.tick,
  blockEventAdd: LOG_KIND_COLORS.blockEvent,
  blockEventRun: LOG_KIND_COLORS.blockEvent,
  ncCore: LOG_KIND_COLORS.nc,
  ppCore: LOG_KIND_COLORS.pp,
  ncTarget: LOG_KIND_COLORS.nc,
  ppTarget: LOG_KIND_COLORS.pp,
  write: LOG_KIND_COLORS.write,
}

/** A `fade` pop is an update core whose stack just ended: it only fades out. */
type Pop = { readonly hint: Hint; readonly born: number; readonly fade: boolean }
interface Pops {
  readonly items: readonly Pop[]
}

export interface SimEventHintsProps {
  /** The Ponder WebGPU canvas to align with. */
  canvas: HTMLCanvasElement | null
  scene: PonderScene | null
  view: CameraView
  /** The active run's visible hints, ordered by `start`; null when no run is active. */
  hints: readonly Hint[] | null
  mode: "tick" | "event"
  /** Steps `from..position` are what the current frame shows; `position` is `-1` before any step. */
  from: number
  position: number
  labels: HintLabels
  boundsMin: Pos
}

type HintState = Omit<SimEventHintsProps, "canvas"> & { previous: number }

function chipText(hint: Hint, labels: HintLabels, updating: boolean): string {
  const head = updating ? `${labels[hint.kind]} · ${labels.updating}` : labels[hint.kind]
  if (!hint.detail) return head
  const detail =
    hint.detail.length > MAX_DETAIL ? `${hint.detail.slice(0, MAX_DETAIL - 1)}…` : hint.detail
  return `${head} · ${detail}`
}

/**
 * Clears on a new hints array or mode, spawns only crossed steps on a
 * contiguous forward move, and replaces the pops on any other seek. In event
 * mode an update core still under way is drawn as a stack hint, not a pop; one
 * whose stack ends on a forward move fades out.
 */
function spawn(previous: Pops, before: HintState, input: HintState, now: number): Pops {
  const { hints, mode, from, position } = input
  const restarted = before.hints !== hints || before.mode !== mode
  if (restarted || !hints || position < 0) return { items: [] }
  if (position === before.previous) return previous

  const forward = position > before.previous && from <= before.previous + 1
  const first = forward ? before.previous + 1 : from
  const spawned = new Map<string, Pop>()
  // The latest hint of a kind on a block wins, so a busy tick stays readable.
  const add = (hint: Hint, fade: boolean): void => {
    const key = `${hint.kind}:${hint.pos.join()}`
    spawned.delete(key)
    spawned.set(key, { hint, born: now, fade })
  }
  for (const hint of hints) {
    if (hint.start > position) break
    if (mode === "event" && STACK_HINTS.has(hint.kind)) {
      if (hint.end >= position) continue
      if (hint.start >= first) add(hint, false)
      else if (forward && hint.end >= before.previous) add(hint, true)
      continue
    }
    if (hint.start >= first) add(hint, false)
  }
  const fresh = [...spawned.values()].slice(-MAX_POPS)
  return { items: position > before.previous ? [...previous.items, ...fresh] : fresh }
}

/**
 * Pops a chip and a mark over the block each event touches: scheduled ticks
 * and block events being added or run, block state changes, and the blocks an
 * NC or PP update reaches. An update core gets a glowing cube at its centre
 * instead of a block outline. In event mode a core stays up, slightly
 * see-through, for the whole update stack it starts, reads "updating" while a
 * deeper stack runs, and fades out once its stack ends; in tick mode it pops
 * like the rest.
 */
export function SimEventHints({
  canvas,
  scene,
  view,
  hints,
  mode,
  from,
  position,
  labels,
  boundsMin,
}: SimEventHintsProps): ReactNode {
  const overlayRef = useRef<HTMLCanvasElement | null>(null)
  const popsRef = useRef<Pops>({ items: [] })
  const rafRef = useRef(0)
  const requestDrawRef = useRef<() => void>(() => {})
  const sizeRef = useMirroredCanvas(canvas, overlayRef, requestDrawRef)
  const stateRef = useRef<HintState>({
    hints,
    mode,
    from,
    position,
    previous: position,
    scene,
    view,
    labels,
    boundsMin,
  })

  // The draw loop reads only the state ref, so it is installed once.
  useEffect(() => {
    const draw = (now: number): void => {
      rafRef.current = 0
      const overlay = overlayRef.current
      const context = overlay?.getContext("2d")
      if (!overlay || !context) return
      const current = stateRef.current
      const { width, height, dpr } = sizeRef.current
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, width, height)
      const shown = current.hints
      const liveScene = current.scene
      if (!liveScene || !shown || width <= 0 || height <= 0) return

      let camera: SceneCamera | undefined
      const project = (x: number, y: number, z: number): [number, number] => {
        camera ??= computeCamera(liveScene, width, height, 1, current.view)
        return camera.sceneToScreen([x, y, z])
      }
      const stacked = new Map<string, number>()
      context.font = CHIP_FONT
      context.textBaseline = "middle"
      context.lineJoin = "round"

      const drawHint = (hint: Hint, alpha: number, rise: number, updating = false): void => {
        const x = hint.pos[0] - current.boundsMin[0]
        const y = hint.pos[1] - current.boundsMin[1]
        const z = hint.pos[2] - current.boundsMin[2]
        const core = STACK_HINTS.has(hint.kind)
        const size = core ? CORE_SIZE : 1
        const inset = (1 - size) / 2
        const corners = Array.from({ length: 8 }, (_, i) =>
          project(
            x + inset + (i & 1) * size,
            y + inset + ((i >> 1) & 1) * size,
            z + inset + ((i >> 2) & 1) * size,
          ),
        )
        if (corners.some(([cx, cy]) => !Number.isFinite(cx) || !Number.isFinite(cy))) return
        const color = COLORS[hint.kind]

        const hull = convexHull(corners)
        if (core) {
          context.shadowColor = color
          context.shadowBlur = CORE_GLOW
        }
        context.globalAlpha = alpha * (core ? 0.6 : 0.16)
        context.fillStyle = color
        context.beginPath()
        for (const [index, [hx, hy]] of hull.entries()) {
          if (index === 0) context.moveTo(hx, hy)
          else context.lineTo(hx, hy)
        }
        context.closePath()
        context.fill()
        context.shadowBlur = 0
        context.globalAlpha = alpha * 0.85
        context.strokeStyle = color
        context.lineWidth = 1.5
        context.beginPath()
        for (const [a, b] of CUBE_EDGES) {
          context.moveTo(corners[a]![0], corners[a]![1])
          context.lineTo(corners[b]![0], corners[b]![1])
        }
        context.stroke()

        const key = hint.pos.join()
        const slot = stacked.get(key) ?? 0
        stacked.set(key, slot + 1)
        const [ax, ay] = project(x + 0.5, y + 1, z + 0.5)
        const text = chipText(hint, current.labels, updating)
        const chipWidth = context.measureText(text).width + CHIP_PAD_X * 2
        const left = ax - chipWidth / 2
        const top = ay - CHIP_LIFT - CHIP_HEIGHT - slot * (CHIP_HEIGHT + CHIP_GAP) + rise
        context.globalAlpha = alpha
        context.fillStyle = color
        context.beginPath()
        context.roundRect(left, top, chipWidth, CHIP_HEIGHT, 4)
        context.fill()
        context.fillStyle = "#ffffff"
        context.fillText(text, left + CHIP_PAD_X, top + CHIP_HEIGHT / 2)
      }

      if (current.mode === "event") {
        const running = shown.filter(
          (hint) =>
            STACK_HINTS.has(hint.kind) &&
            hint.start <= current.position &&
            hint.end >= current.position,
        )
        // Running cores nest, so each one but the deepest waits on a deeper stack.
        const deepest = running.at(-1)?.start ?? -1
        for (const hint of running) drawHint(hint, STACK_ALPHA, 0, hint.start < deepest)
      }

      const alive: Pop[] = []
      for (const pop of popsRef.current.items) {
        const age = now - pop.born
        if (age >= (pop.fade ? POP_OUT_MS : POP_LIFE_MS)) continue
        alive.push(pop)
        if (pop.fade) {
          drawHint(pop.hint, STACK_ALPHA * (1 - age / POP_OUT_MS), 0)
          continue
        }
        const alpha =
          age < POP_IN_MS
            ? age / POP_IN_MS
            : age < POP_IN_MS + POP_HOLD_MS
              ? 1
              : 1 - (age - POP_IN_MS - POP_HOLD_MS) / POP_OUT_MS
        const rise = age < POP_IN_MS ? POP_RISE * (1 - age / POP_IN_MS) : 0
        drawHint(pop.hint, Math.max(alpha, 0), rise)
      }
      context.globalAlpha = 1
      popsRef.current = { items: alive }
      if (alive.length > 0) rafRef.current = requestAnimationFrame(draw)
    }
    requestDrawRef.current = () => {
      if (rafRef.current === 0) rafRef.current = requestAnimationFrame(draw)
    }
    return () => {
      if (rafRef.current !== 0) cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
      requestDrawRef.current = () => {}
    }
  }, [sizeRef])

  // Fold the latest props into the draw state, advance the chip machine, redraw.
  useEffect(() => {
    const next: HintState = {
      hints,
      mode,
      from,
      position,
      previous: position,
      scene,
      view,
      labels,
      boundsMin,
    }
    popsRef.current = spawn(popsRef.current, stateRef.current, next, performance.now())
    stateRef.current = next
    requestDrawRef.current()
  }, [hints, mode, from, position, scene, view, labels, boundsMin])

  const host = canvas?.parentElement
  return host
    ? createPortal(<canvas ref={overlayRef} aria-hidden className={OVERLAY_CLASS} />, host)
    : null
}

"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { type CameraView, computeCamera, type PonderScene } from "@gtmc/ponder"
import { MousePointerClick } from "lucide-react"
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"

import type { NodeAction } from "@/lib/microtiming/graph"
import { convexHull, CUBE_EDGES } from "@/lib/microtiming/outline"
import { boxesOf } from "@/lib/microtiming/pick"

import { OVERLAY_CLASS } from "./use-mirrored-canvas"

/** Stem between a block and its label, in CSS pixels. */
const STEM = 14
/** Space kept between two labels pushed apart, in CSS pixels. */
const LABEL_GAP = 4
/** Matches `--animate-hint-out`. */
const LEAVE_MS = 200
const LEAVE_CLASS = "motion-safe:animate-hint-out motion-reduce:hidden"

type Point = [number, number]

interface Pin {
  readonly action: NodeAction
  /** Top centre of the clicked cells, where the stem starts. */
  readonly anchor: Point
  readonly hull: readonly Point[]
  readonly edges: string
}

export interface MicrotimingActionHintsProps {
  /** The Ponder WebGPU canvas to align with. */
  canvas: HTMLCanvasElement
  scene: PonderScene
  view: CameraView
  actions: readonly NodeAction[]
  boundsMin: Pos
  onAction: (action: NodeAction) => void
  /** The actions just went away; fade out and take no clicks. */
  leaving: boolean
}

function useElementSize(element: HTMLElement): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const measure = (): void => {
      const width = element.clientWidth
      const height = element.clientHeight
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return size
}

/**
 * The actions to draw: the current ones, else for `LEAVE_MS` the ones that just went
 * away, so they can fade out instead of vanishing when a run starts.
 */
export function useLeavingActions(actions: readonly NodeAction[] | null): {
  actions: readonly NodeAction[] | null
  leaving: boolean
} {
  const [previous, setPrevious] = useState(actions)
  const [lingering, setLingering] = useState<readonly NodeAction[] | null>(null)
  if (actions !== previous) {
    setPrevious(actions)
    setLingering(actions === null ? previous : null)
  }
  useEffect(() => {
    if (!lingering) return
    const timer = setTimeout(() => setLingering(null), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [lingering])
  return actions ? { actions, leaving: false } : { actions: lingering, leaving: lingering !== null }
}

function pinsOf(
  scene: PonderScene,
  width: number,
  height: number,
  view: CameraView,
  actions: readonly NodeAction[],
  boundsMin: Pos,
): Pin[] {
  if (width <= 0 || height <= 0) return []
  const camera = computeCamera(scene, width, height, 1, view)
  const pins: Pin[] = []
  for (const action of actions) {
    // A door without a declared half spans two cells; one box and one label cover both.
    const boxes = boxesOf(action, boundsMin)
    const min = [0, 1, 2].map((axis) => Math.min(...boxes.map((box) => box.min[axis]!)))
    const max = [0, 1, 2].map((axis) => Math.max(...boxes.map((box) => box.min[axis]!)) + 1)
    const corners = Array.from({ length: 8 }, (_, i) =>
      camera.sceneToScreen([
        i & 1 ? max[0]! : min[0]!,
        i & 2 ? max[1]! : min[1]!,
        i & 4 ? max[2]! : min[2]!,
      ]),
    )
    if (corners.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) continue
    pins.push({
      action,
      anchor: camera.sceneToScreen([(min[0]! + max[0]!) / 2, max[1]!, (min[2]! + max[2]!) / 2]),
      hull: convexHull(corners),
      edges: CUBE_EDGES.map(([a, b]) => `M${corners[a]!.join(" ")}L${corners[b]!.join(" ")}`).join(
        "",
      ),
    })
  }
  return pins
}

/**
 * Outlines each clickable block while a node waits for input and pins a
 * clickable label above it. Labels that would overlap are lifted on longer
 * stems, the label nearest the bottom of the view keeps the short one.
 */
export function MicrotimingActionHints({
  canvas,
  scene,
  view,
  actions,
  boundsMin,
  onAction,
  leaving,
}: MicrotimingActionHintsProps): ReactNode {
  const { width, height } = useElementSize(canvas)
  const labelRefs = useRef<(HTMLDivElement | null)[]>([])
  const [hovered, setHovered] = useState<NodeAction | null>(null)
  const pins = pinsOf(scene, width, height, view, actions, boundsMin)

  // Label sizes are only known after layout, so stems are set straight on the DOM.
  useLayoutEffect(() => {
    const placed: { left: number; right: number; top: number; bottom: number }[] = []
    const order = pins
      .map((_, index) => index)
      .toSorted((a, b) => pins[b]!.anchor[1] - pins[a]!.anchor[1])
    for (const index of order) {
      const element = labelRefs.current[index]
      if (!element) continue
      const [x, y] = pins[index]!.anchor
      const label = element.lastElementChild as HTMLElement
      const left = x - label.offsetWidth / 2
      const right = x + label.offsetWidth / 2
      let lift = STEM
      // Each overlap lifts the label above the one it hits, so the loop ends.
      for (let moved = true; moved;) {
        moved = false
        for (const other of placed) {
          const bottom = y - lift
          const top = bottom - label.offsetHeight
          if (
            left < other.right &&
            right > other.left &&
            top < other.bottom + LABEL_GAP &&
            bottom > other.top - LABEL_GAP
          ) {
            lift = y - other.top + LABEL_GAP
            moved = true
          }
        }
      }
      const bottom = y - lift
      placed.push({ left, right, top: bottom - label.offsetHeight, bottom })
      element.style.setProperty("--lift", `${lift}px`)
    }
  })

  const host = canvas.parentElement
  if (!host) return null
  return createPortal(
    <>
      <svg
        aria-hidden
        className={`${OVERLAY_CLASS} ${leaving ? LEAVE_CLASS : "motion-safe:animate-hint-in"}`}>
        {pins.map((pin) => (
          <g key={pin.action.action} className="fill-tech-signal stroke-tech-signal">
            <polygon
              points={pin.hull.map((point) => point.join(",")).join(" ")}
              fillOpacity={pin.action === hovered ? 0.3 : 0.15}
              className="stroke-none motion-safe:animate-pulse"
            />
            <path d={pin.edges} fill="none" strokeWidth={1.5} strokeLinecap="round" />
          </g>
        ))}
      </svg>
      {pins.map((pin, index) => (
        <div
          key={pin.action.action}
          ref={(element) => {
            labelRefs.current[index] = element
          }}
          className={`pointer-events-none absolute size-0 ${leaving ? LEAVE_CLASS : "motion-safe:animate-hint-in"}`}
          style={
            { left: pin.anchor[0], top: pin.anchor[1], "--lift": `${STEM}px` } as CSSProperties
          }>
          <span className="bg-tech-signal absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" />
          <span className="bg-tech-signal absolute bottom-0 left-0 h-[var(--lift)] w-px -translate-x-1/2" />
          <button
            type="button"
            disabled={leaving}
            className="border-tech-signal bg-tech-bg/95 text-tech-signal hover:bg-tech-signal hover:text-tech-signal-ink focus-visible:bg-tech-signal focus-visible:text-tech-signal-ink pointer-events-auto absolute bottom-[var(--lift)] left-0 flex -translate-x-1/2 items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[11px] leading-4 whitespace-nowrap shadow-sm transition-colors focus-visible:outline-none disabled:pointer-events-none"
            onClick={() => onAction(pin.action)}
            onPointerEnter={() => setHovered(pin.action)}
            onPointerLeave={() => setHovered(null)}
            onFocus={() => setHovered(pin.action)}
            onBlur={() => setHovered(null)}>
            <MousePointerClick aria-hidden className="size-3" />
            {pin.action.action}
          </button>
        </div>
      ))}
    </>,
    host,
  )
}

"use client"

import type { DoorHalf, Pos } from "@gtmc/microtiming/wire"
import { type CameraView, computeCamera, type PonderScene } from "@gtmc/ponder"
import { MousePointerClick } from "lucide-react"
import { useTranslations } from "next-intl"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { layoutCallouts, type Rect } from "@/lib/microtiming/callout-layout"
import { convexHull, CUBE_EDGES } from "@/lib/microtiming/outline"
import { boxesOf, type PickableAction } from "@/lib/microtiming/pick"

import { OVERLAY_CLASS } from "./use-mirrored-canvas"

/** Closest a hinted box may come to the eye, in blocks along the view axis. */
const NEAR_DEPTH = 0.05
/** Time constant of a label easing to a new spot, in milliseconds. */
const EASE_MS = 70
/** Below this gap, in CSS pixels, an easing label snaps onto its spot. */
const SETTLE_PX = 0.25
/** Matches `--animate-hint-out`. */
const LEAVE_MS = 200
const LEAVE_CLASS = "motion-safe:animate-hint-out motion-reduce:hidden"
/** Placing labels takes time cubic in their number, so more actions than this get plain dots. */
const MAX_CALLOUTS = 24

type Point = [number, number]

interface Pin<A extends PickableAction> {
  readonly key: string
  readonly action: A
  /** Centre of the box's top face, where the leader line starts. */
  readonly anchor: Point
  readonly hull: readonly Point[]
  readonly edges: string
}

export interface MicrotimingActionHintsProps<A extends PickableAction> {
  /** The Ponder WebGPU canvas to align with. */
  canvas: HTMLCanvasElement
  scene: PonderScene
  view: CameraView
  actions: readonly A[]
  boundsMin: Pos
  onAction: (action: A, half?: DoorHalf) => void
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
export function useLeavingActions<A>(actions: readonly A[] | null): {
  actions: readonly A[] | null
  leaving: boolean
} {
  const [previous, setPrevious] = useState(actions)
  const [lingering, setLingering] = useState<readonly A[] | null>(null)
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

function pinsOf<A extends PickableAction>(
  scene: PonderScene,
  width: number,
  height: number,
  view: CameraView,
  actions: readonly A[],
  boundsMin: Pos,
): Pin<A>[] {
  if (width <= 0 || height <= 0) return []
  const camera = computeCamera(scene, width, height, 1, view)
  const pins: Pin<A>[] = []
  for (const action of actions) {
    // A door without a declared half spans two cells; one box and one label cover both.
    const boxes = boxesOf(action, boundsMin)
    const min = [0, 1, 2].map((axis) => Math.min(...boxes.map((box) => box.min[axis]!)))
    const max = [0, 1, 2].map((axis) => Math.max(...boxes.map((box) => box.min[axis]!)) + 1)
    const points = Array.from({ length: 8 }, (_, i): [number, number, number] => [
      i & 1 ? max[0]! : min[0]!,
      i & 2 ? max[1]! : min[1]!,
      i & 4 ? max[2]! : min[2]!,
    ])
    // A free camera can stand among the blocks; skip boxes reaching behind the eye.
    const s = camera.screen
    if (points.some(([x, y, z]) => s[3]! * x + s[7]! * y + s[11]! * z + s[15]! < NEAR_DEPTH)) {
      continue
    }
    const corners = points.map((point) => camera.sceneToScreen(point))
    pins.push({
      key: `${action.half ?? ""}:${action.action}`,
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

const boundsOf = (points: readonly Point[]): Rect => ({
  left: Math.min(...points.map(([x]) => x)),
  top: Math.min(...points.map(([, y]) => y)),
  right: Math.max(...points.map(([x]) => x)),
  bottom: Math.max(...points.map(([, y]) => y)),
})

/**
 * Outlines each clickable block while a node waits for input and points a
 * clickable label at it with a leader line. Each label's side, direction and
 * leader length are searched so labels stay clear of one another and of the boxes.
 * With many actions a dot on each box replaces its label. The pointer goes through
 * a dot to the block, and the keyboard can still reach it.
 */
export function MicrotimingActionHints<A extends PickableAction>({
  canvas,
  scene,
  view,
  actions,
  boundsMin,
  onAction,
  leaving,
}: MicrotimingActionHintsProps<A>): ReactNode {
  const t = useTranslations("ponderPlayback.controls")
  const { width, height } = useElementSize(canvas)
  const labelRefs = useRef<(HTMLButtonElement | null)[]>([])
  const leaderRefs = useRef<(SVGPathElement | null)[]>([])
  const spots = useRef<ReadonlyMap<string, string>>(new Map())
  /** Per label: elbow, leader end and label corner, relative to the anchor; shown and goal. */
  const shown = useRef(new Map<string, number[]>())
  const lastFrame = useRef<number | null>(null)
  const drawn = useRef<readonly Pin<A>[]>([])
  const [hovered, setHovered] = useState<A | null>(null)
  const pins = pinsOf(scene, width, height, view, actions, boundsMin)
  // Counts the actions, not the pins, so that moving the camera never switches between the two.
  const dense = actions.length > MAX_CALLOUTS

  // Label sizes are only known after layout, so placements are set straight on the DOM.
  // The camera moves labels at once; a label changing spot eases over, so only the
  // offsets from its anchor animate.
  const draw = useCallback(() => {
    for (const [index, pin] of drawn.current.entries()) {
      const o = shown.current.get(pin.key)
      if (!o) continue
      const [x, y] = pin.anchor
      const element = labelRefs.current[index]
      element?.style.setProperty("left", `${x + o[4]!}px`)
      element?.style.setProperty("top", `${y + o[5]!}px`)
      leaderRefs.current[index]?.setAttribute(
        "d",
        `M${x} ${y}L${x + o[0]!} ${y + o[1]!}L${x + o[2]!} ${y + o[3]!}`,
      )
    }
  }, [])

  useLayoutEffect(() => {
    if (dense) {
      drawn.current = []
      shown.current.clear()
      lastFrame.current = null
      return
    }
    const callouts = pins.map((pin, index) => {
      const label = labelRefs.current[index]
      return {
        key: pin.key,
        anchor: pin.anchor,
        width: label?.offsetWidth ?? 0,
        height: label?.offsetHeight ?? 0,
      }
    })
    const placements = layoutCallouts(
      callouts,
      pins.map((pin) => boundsOf(pin.hull)),
      { width, height },
      spots.current,
    )
    spots.current = new Map(placements.map((p, index) => [callouts[index]!.key, p.spot]))
    const nextGoals = new Map<string, number[]>()
    for (const [index, { elbow, end, label }] of placements.entries()) {
      const { key, anchor } = callouts[index]!
      const [x, y] = anchor
      nextGoals.set(key, [
        elbow[0] - x,
        elbow[1] - y,
        end[0] - x,
        end[1] - y,
        label.left - x,
        label.top - y,
      ])
    }
    drawn.current = pins
    const snap = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    for (const key of shown.current.keys()) if (!nextGoals.has(key)) shown.current.delete(key)
    let moving = false
    for (const [key, goal] of nextGoals) {
      const offset = shown.current.get(key)
      if (snap || !offset) shown.current.set(key, [...goal])
      else moving ||= goal.some((value, i) => value !== offset[i])
    }
    draw()
    if (!moving) {
      lastFrame.current = null
      return
    }

    let frameId: number
    lastFrame.current ??= performance.now()
    const step = (now: number) => {
      const elapsed = Math.max(0, Math.min(now - lastFrame.current!, 100))
      const k = 1 - Math.exp(-elapsed / EASE_MS)
      lastFrame.current = now
      let settled = true
      for (const [key, goal] of nextGoals) {
        const o = shown.current.get(key)
        if (!o) continue
        for (const [i, target] of goal.entries()) {
          const gap = target - o[i]!
          if (Math.abs(gap) < SETTLE_PX) o[i] = target
          else {
            o[i]! += gap * k
            settled = false
          }
        }
      }
      draw()
      if (settled) lastFrame.current = null
      else frameId = requestAnimationFrame(step)
    }
    frameId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frameId)
  })

  const host = canvas.parentElement
  if (!host) return null
  return createPortal(
    <>
      <svg
        aria-hidden
        className={`${OVERLAY_CLASS} ${leaving ? LEAVE_CLASS : "motion-safe:animate-hint-in"}`}>
        {pins.map((pin) => (
          <g key={pin.key} className="fill-info stroke-info">
            <polygon
              points={pin.hull.map((point) => point.join(",")).join(" ")}
              fillOpacity={pin.action === hovered ? 0.3 : 0.15}
              className="stroke-none motion-safe:animate-pulse"
            />
            <path d={pin.edges} fill="none" strokeWidth={1.5} strokeLinecap="round" />
          </g>
        ))}
        {dense
          ? null
          : pins.map((pin, index) => (
              <path
                key={pin.key}
                ref={(element) => {
                  leaderRefs.current[index] = element
                }}
                fill="none"
                strokeWidth={1.25}
                className="stroke-info"
              />
            ))}
      </svg>
      {pins.map((pin, index) => {
        const name =
          pin.action.type === "door" && pin.action.half
            ? t(pin.action.half === "upper" ? "doorUpper" : "doorLower", {
                action: pin.action.action,
              })
            : pin.action.action
        const handlers = {
          onClick: () => onAction(pin.action, pin.action.half),
          onFocus: () => setHovered(pin.action),
          onBlur: () => setHovered(null),
        }
        return dense ? (
          <button
            key={`dot:${pin.key}`}
            type="button"
            disabled={leaving}
            aria-label={name}
            className={`bg-info focus-ring pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 ${leaving ? LEAVE_CLASS : ""}`}
            style={{ left: pin.anchor[0], top: pin.anchor[1] }}
            {...handlers}
          />
        ) : (
          <button
            key={pin.key}
            ref={(element) => {
              labelRefs.current[index] = element
            }}
            type="button"
            disabled={leaving}
            className={`border-info bg-background/95 text-info hover:bg-info hover:text-info-foreground focus-visible:bg-info focus-visible:text-info-foreground pointer-events-auto absolute flex min-h-11 min-w-11 items-center gap-1 border px-1.5 py-0.5 font-mono text-xs leading-4 whitespace-nowrap shadow-sm transition-colors focus-visible:outline-none disabled:pointer-events-none sm:min-h-0 sm:min-w-0 ${leaving ? LEAVE_CLASS : "motion-safe:animate-hint-in"}`}
            onPointerEnter={() => setHovered(pin.action)}
            onPointerLeave={() => setHovered(null)}
            {...handlers}>
            <MousePointerClick aria-hidden className="size-3" />
            {name}
          </button>
        )
      })}
    </>,
    host,
  )
}

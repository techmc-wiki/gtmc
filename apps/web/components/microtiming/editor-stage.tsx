"use client"

import type { Preview } from "@gtmc/microtiming/runtime"
import type { ActionType, DoorHalf, Pos } from "@gtmc/microtiming/wire"
import {
  type CameraView,
  computeCamera,
  IDENTITY_VIEW,
  type PonderScene,
  type SceneCamera,
} from "@gtmc/ponder"
import { useTranslations } from "next-intl"
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createPortal } from "react-dom"

import {
  MicrotimingActionHints,
  useLeavingActions,
} from "@/components/articles/microtiming-action-hints"
import { MicrotimingViewControls } from "@/components/articles/microtiming-view-controls"
import PonderViewer from "@/components/articles/ponder-viewer"
import { OVERLAY_CLASS } from "@/components/articles/use-mirrored-canvas"
import { blockGrid, castRay } from "@/lib/microtiming/block-grid"
import type { BotMark } from "@/lib/microtiming/editor-page"
import { CUBE_EDGES } from "@/lib/microtiming/outline"
import { pickAction, type PickableAction } from "@/lib/microtiming/pick"
import { previewStageSource } from "@/lib/ponder/live-stage"
import type { PonderPlayer } from "@/lib/ponder/render/player"

type Bounds = Preview["bounds"]

export type StagePick =
  | { kind: "action"; type: ActionType; at: Pos; half: DoorHalf }
  | {
      kind: "block"
      at: Pos
      state: string
      /** The empty-side neighbour of the face that was hit. */
      against: Pos
    }

export interface EditorStageProps {
  /** Changes only when another schematic is loaded. */
  sourceKey: string
  preview: Preview
  /** Declared actions, drawn as labelled marks. */
  actions: readonly (PickableAction & { type: ActionType })[]
  /** Fake players, and the places of the one being edited. */
  bots: readonly BotMark[]
  /** The simulated range, or null when the file sets none. */
  bounds: Bounds | null
  selected: Pos | null
  /** `action` finds clickable blocks only, through whatever is in front. `block` takes the nearest block. */
  pick: "action" | "block"
  onPick: (hit: StagePick) => void
}

/** Turning a locked view further than this while the button is down is a drag, not a pick. */
const AIM_SLOP_DEGREES = 1
/** Closest a mark may come to the eye, in blocks along the view axis. */
const NEAR_DEPTH = 0.05
const NO_SUBSCRIBE = () => () => {}
const NO_SNAPSHOT = () => null

/** The schematic with its marks, before any simulation runs. */
export default function EditorStage({
  sourceKey,
  preview,
  actions,
  bots,
  bounds,
  selected,
  pick,
  onPick,
}: EditorStageProps) {
  const container = useRef<HTMLDivElement>(null)
  const [attachedPlayer, setPlayer] = useState<PonderPlayer | null>(null)
  const [attachedCanvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [actionHintsHidden, setActionHintsHidden] = useState(false)
  const snapshot = useSyncExternalStore(
    attachedPlayer?.subscribe ?? NO_SUBSCRIBE,
    attachedPlayer?.getSnapshot ?? NO_SNAPSHOT,
    NO_SNAPSHOT,
  )
  const deviceLost = snapshot?.status === "device-lost"
  const player = deviceLost ? null : attachedPlayer
  const canvas = deviceLost ? null : attachedCanvas
  const view = snapshot?.view ?? IDENTITY_VIEW
  const origin = preview.bounds.min
  const source = useMemo(() => previewStageSource(sourceKey, preview), [sourceKey, preview])
  const handlePlayer = useCallback((next: PonderPlayer | null) => {
    // The first tick shows the blocks. Nothing plays after that.
    next?.getScene().tick()
    setPlayer(next)
  }, [])
  usePicking({ canvas, player, preview, pick, onPick })
  const hints = useLeavingActions(actions.length > 0 && !actionHintsHidden ? actions : null)

  return (
    <div ref={container} className="relative w-full">
      <PonderViewer
        key={sourceKey}
        source={source}
        onPlayer={handlePlayer}
        onCanvas={setCanvas}
        externalNavigation
        externalTimeline
        autoPlay={false}
      />
      <MicrotimingViewControls
        containerRef={container}
        player={player}
        canvas={canvas}
        fullscreen={false}
        actionHints={
          actions.length > 0
            ? { hidden: actionHintsHidden, toggle: () => setActionHintsHidden((h) => !h) }
            : null
        }
      />
      {canvas && player ? (
        <StageMarks
          canvas={canvas}
          scene={player.getScene()}
          view={view}
          origin={origin}
          bots={bots}
          bounds={bounds}
          selected={selected}
        />
      ) : null}
      {canvas && player && hints.actions ? (
        <MicrotimingActionHints
          canvas={canvas}
          scene={player.getScene()}
          view={view}
          actions={hints.actions}
          boundsMin={origin}
          onAction={({ type, at }, half = "lower") => onPick({ kind: "action", type, at, half })}
          leaving={hints.leaving}
        />
      ) : null}
    </div>
  )
}

function usePicking({
  canvas,
  player,
  preview,
  pick,
  onPick,
}: Pick<EditorStageProps, "preview" | "pick" | "onPick"> & {
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
}) {
  const grid = useMemo(() => blockGrid(preview.cells), [preview])
  const clickable = useMemo(
    () => preview.actions.map(({ type, at, state }) => ({ type, at, action: state })),
    [preview],
  )

  const hitAt = useEffectEvent(
    (target: PonderPlayer, { width, height }: DOMRect, x: number, y: number): StagePick | null => {
      if (width <= 0 || height <= 0) return null
      const scene = target.getScene()
      const { view } = target.getSnapshot()
      const { min } = preview.bounds
      if (pick === "action") {
        const hit = pickAction(scene, { width, height }, x, y, clickable, min, view)
        return hit && { kind: "action", type: hit.action.type, at: hit.action.at, half: hit.half }
      }
      const ray = computeCamera(scene, width, height, 1, view).rayThrough(x, y)
      const [ex, ey, ez] = ray.origin
      const hit = castRay(grid, [ex + min[0], ey + min[1], ez + min[2]], ray.direction)
      return hit && { kind: "block", ...hit }
    },
  )
  const report = useEffectEvent((hit: StagePick | null) => {
    if (hit) onPick(hit)
  })

  useEffect(() => {
    const host = canvas?.parentElement
    if (!canvas || !host || !player) return
    const controller = new AbortController()
    const { signal } = controller

    // The orbit gestures stop the click that ends a drag before it gets here.
    canvas.addEventListener(
      "click",
      ({ clientX, clientY }) => {
        const rect = canvas.getBoundingClientRect()
        report(hitAt(player, rect, clientX - rect.left, clientY - rect.top))
      },
      { signal },
    )
    canvas.addEventListener(
      "pointermove",
      ({ pointerType, buttons, clientX, clientY }) => {
        if (pointerType === "touch" || buttons !== 0) return
        const rect = canvas.getBoundingClientRect()
        // Without the mouse locked, a click in the free camera locks it and picks nothing.
        const over =
          !player.getSnapshot().view.eye &&
          hitAt(player, rect, clientX - rect.left, clientY - rect.top)
        canvas.style.cursor = over ? "pointer" : ""
      },
      { signal },
    )

    // The free camera swallows clicks on the canvas, so these listen above it. With the mouse
    // locked there is no pointer, and the reader aims with the middle of the picture.
    let aim: CameraView | null = null
    host.addEventListener(
      "pointerdown",
      () => {
        aim = document.pointerLockElement === canvas ? player.getSnapshot().view : null
      },
      { capture: true, signal },
    )
    host.addEventListener(
      "click",
      () => {
        if (!aim || document.pointerLockElement !== canvas) return
        const { yaw, pitch } = player.getSnapshot().view
        if (Math.hypot(yaw - aim.yaw, pitch - aim.pitch) > AIM_SLOP_DEGREES) return
        const rect = canvas.getBoundingClientRect()
        report(hitAt(player, rect, rect.width / 2, rect.height / 2))
      },
      { capture: true, signal },
    )
    return () => {
      controller.abort()
      canvas.style.cursor = ""
    }
  }, [canvas, player])
}

/** SVG path of a box's edges, each cut to the part in front of the eye and inside the picture. */
function boxPath(camera: SceneCamera, width: number, height: number, min: Pos, max: Pos): string {
  const s = camera.screen
  // Homogeneous pixels: a point is visible when 0 <= x <= width * w, likewise y, and w is ahead.
  const corners = Array.from({ length: 8 }, (_, i) => {
    const x = i & 1 ? max[0] : min[0]
    const y = i & 2 ? max[1] : min[1]
    const z = i & 4 ? max[2] : min[2]
    const [px, py, w] = [0, 1, 3].map(
      (row) => s[row]! * x + s[row + 4]! * y + s[row + 8]! * z + s[row + 12]!,
    ) as Pos
    return { px, py, w, inside: [w - NEAR_DEPTH, px, width * w - px, py, height * w - py] }
  })
  let path = ""
  for (const [i, j] of CUBE_EDGES) {
    const a = corners[i]!
    const b = corners[j]!
    let from = 0
    let to = 1
    for (const [plane, da] of a.inside.entries()) {
      const db = b.inside[plane]!
      if (da < 0 && db < 0) to = -1
      else if (da < 0) from = Math.max(from, da / (da - db))
      else if (db < 0) to = Math.min(to, da / (da - db))
    }
    if (from >= to) continue
    const [start, end] = [from, to].map((t) => {
      const w = a.w + (b.w - a.w) * t
      return `${(a.px + (b.px - a.px) * t) / w} ${(a.py + (b.py - a.py) * t) / w}`
    })
    path += `M${start}L${end}`
  }
  return path
}

/** Outlines of the simulated range, the fake players and the selected block. */
function StageMarks({
  canvas,
  scene,
  view,
  origin,
  bots,
  bounds,
  selected,
}: Pick<EditorStageProps, "bots" | "bounds" | "selected"> & {
  canvas: HTMLCanvasElement
  scene: PonderScene
  view: CameraView
  origin: Pos
}) {
  const t = useTranslations("MicrotimingPlayground.editor.stage")
  const subscribeSize = useCallback(
    (onChange: () => void) => {
      const observer = new ResizeObserver(onChange)
      observer.observe(canvas)
      return () => observer.disconnect()
    },
    [canvas],
  )
  const width = useSyncExternalStore(subscribeSize, () => canvas.clientWidth)
  const height = useSyncExternalStore(subscribeSize, () => canvas.clientHeight)
  const host = canvas.parentElement
  if (!host || width <= 0 || height <= 0) return null

  const camera = computeCamera(scene, width, height, 1, view)
  const outline = (min: Pos, max: Pos) =>
    boxPath(
      camera,
      width,
      height,
      [min[0] - origin[0], min[1] - origin[1], min[2] - origin[2]],
      [max[0] - origin[0] + 1, max[1] - origin[1] + 1, max[2] - origin[2] + 1],
    )
  // Several fake players may use one position; they share its outline and stack their labels.
  const crews = new Map<string, { at: Pos; labels: string[] }>()
  for (const { kind, number, at } of bots) {
    const label = t(kind, { n: number })
    const key = at.join()
    const crew = crews.get(key)
    if (crew) crew.labels.push(label)
    else crews.set(key, { at, labels: [label] })
  }
  const selectedPath = selected && outline(selected, selected)

  return createPortal(
    <>
      <svg aria-hidden className={OVERLAY_CLASS} fill="none" strokeLinecap="round">
        {bounds ? (
          <path
            d={outline(bounds.min, bounds.max)}
            className="stroke-border-strong"
            strokeWidth={1.5}
          />
        ) : null}
        {[...crews].map(([key, { at }]) => (
          <path key={key} d={outline(at, at)} className="stroke-success" strokeWidth={1.5} />
        ))}
        {selectedPath ? (
          <>
            <path d={selectedPath} className="stroke-background" strokeWidth={5} />
            <path d={selectedPath} className="stroke-foreground" strokeWidth={2.5} />
          </>
        ) : null}
        {view.eye ? (
          <>
            <path
              d={`M${width / 2 - 8} ${height / 2}h16m-8 -8v16`}
              className="stroke-background"
              strokeWidth={4}
            />
            <path
              d={`M${width / 2 - 8} ${height / 2}h16m-8 -8v16`}
              className="stroke-foreground"
              strokeWidth={1.5}
            />
          </>
        ) : null}
      </svg>
      {[...crews].map(([key, { at, labels }]) => {
        const top = [at[0] - origin[0] + 0.5, at[1] - origin[1] + 1, at[2] - origin[2] + 0.5]
        const s = camera.screen
        if (s[3]! * top[0]! + s[7]! * top[1]! + s[11]! * top[2]! + s[15]! < NEAR_DEPTH) return null
        const [x, y] = camera.sceneToScreen(top as Pos)
        if (x < 0 || x > width || y < 0 || y > height) return null
        return (
          <div
            key={key}
            className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-full flex-col pb-1"
            style={{ left: x, top: y }}>
            {labels.map((label) => (
              <span
                key={label}
                className="border-success bg-background/95 text-success mono-label border px-1.5 py-0.5 whitespace-nowrap">
                {label}
              </span>
            ))}
          </div>
        )
      })}
    </>,
    host,
  )
}

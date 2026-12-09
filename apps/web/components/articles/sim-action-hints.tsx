"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { BlockPos, computeCamera, type CameraView } from "@gtmc/ponder"
import { MousePointerClick } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"

import type { PonderPlayer } from "@/lib/ponder/render/player"
import type { NodeAction } from "@/lib/ponder/sim/graph"
import { boxesOf } from "@/lib/ponder/sim/pick"

const ACTION_SLOT = "sim-actions"
const PROMPT_CLASS =
  "border-tech-main/70 bg-surface-overlay/90 text-tech-main border px-3 py-1 font-mono text-xs shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-tech-main)_40%,transparent),0_0_14px_color-mix(in_oklab,var(--color-tech-main)_50%,transparent)] backdrop-blur-sm"

export interface SimActionHintsProps {
  /** The Ponder canvas; the hints are portalled over it. */
  canvas: HTMLCanvasElement | null
  player: PonderPlayer
  view: CameraView
  /** Scene time; a seek rebuilds the scene's outlines, so the outline is reapplied on change. */
  time: number
  actions: readonly NodeAction[]
  boundsMin: Pos
  prompt: string
}

/** Outlines the clickable blocks and labels each with its action while a node waits for input. */
export function SimActionHints({
  canvas,
  player,
  view,
  time,
  actions,
  boundsMin,
  prompt,
}: SimActionHintsProps): ReactNode {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!canvas) return
    const measure = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [canvas])

  const targets = useMemo(
    () => actions.map((action) => ({ action, cells: boxesOf(action, boundsMin) })),
    [actions, boundsMin],
  )

  useEffect(() => {
    const scene = player.getScene()
    const blocks = targets.flatMap(({ cells }) =>
      cells.map(({ min }) => new BlockPos(min[0], min[1], min[2])),
    )
    scene.outliner.showCluster("output", ACTION_SLOT, blocks)
    player.invalidate()
    return () => {
      scene.outliner.showCluster("output", ACTION_SLOT, [])
      player.invalidate()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a seek rebuilds the scene and drops its outlines
  }, [player, targets, time])

  const host = canvas?.parentElement
  if (!host || size.width <= 0 || size.height <= 0) return null
  const camera = computeCamera(player.getScene(), size.width, size.height, 1, view)
  const chips = targets.map(({ action, cells }) => {
    const top = cells.reduce((highest, cell) => (cell.min[1] > highest.min[1] ? cell : highest))
    const [x, y] = camera.sceneToScreen([top.min[0] + 0.5, top.min[1] + 1, top.min[2] + 0.5])
    return { key: `${action.action}@${action.at.join()}`, label: action.action, x, y }
  })

  return createPortal(
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-x-0 top-3 flex justify-center">
        <span className={PROMPT_CLASS}>{prompt}</span>
      </div>
      {chips.map((chip) =>
        Number.isFinite(chip.x) && Number.isFinite(chip.y) ? (
          <span
            key={chip.key}
            className="border-tech-main/60 bg-surface-overlay/90 text-tech-main-dark absolute flex -translate-x-1/2 -translate-y-[calc(100%+4px)] items-center gap-1 border px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap shadow-sm"
            style={{ left: chip.x, top: chip.y }}>
            <MousePointerClick aria-hidden className="size-3" />
            {chip.label}
          </span>
        ) : null,
      )}
    </div>,
    host,
  )
}

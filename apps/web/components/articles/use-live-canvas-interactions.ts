"use client"

import type { WorkerMessage } from "@gtmc/microtiming/live"
import type { DoorHalf, Pos } from "@gtmc/microtiming/wire"
import { BlockPos, type PonderScene, Selection } from "@gtmc/ponder"
import { useCallback, useEffect, useMemo } from "react"

import { attachActionPicking, lowerHalfOf, type PickableAction } from "@/lib/microtiming/pick"
import type { PonderPlayer } from "@/lib/ponder/render/player"

type LiveReady = Extract<WorkerMessage, { type: "ready" }>

interface LiveActionPickingProps {
  ready: LiveReady | null
  click: (actionId: string, half?: DoorHalf) => void
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
  boundsMin: Pos
  running: boolean
  target: number | null
}

/** The actions the reader can click while the live session waits at a gate. */
export interface LiveActionChoices {
  actions: PickableAction[]
  offered: boolean
  onAction: (action: PickableAction, half?: DoorHalf) => void
}

export function useLiveActionPicking({
  ready,
  click,
  canvas,
  player,
  boundsMin,
  running,
  target,
}: LiveActionPickingProps): LiveActionChoices {
  const actions = useMemo<PickableAction[]>(
    () =>
      ready?.actions.map(({ id, at, type, half }) => ({
        action: id,
        at: type === "door" ? lowerHalfOf(ready.cells, at) : at,
        type,
        half,
      })) ?? [],
    [ready],
  )
  const canClick = running && target === null
  const onAction = useCallback(
    (action: PickableAction, half?: DoorHalf) => click(action.action, half ?? action.half),
    [click],
  )
  useEffect(() => {
    if (canClick && canvas && player) {
      return attachActionPicking(canvas, player, actions, boundsMin, onAction)
    }
  }, [actions, boundsMin, canClick, canvas, onAction, player])
  return { actions, offered: canClick && actions.length > 0, onAction }
}

/** Highlights the blocks a hovered log or queue row refers to. */
export function useLiveLogHover(
  scene: PonderScene | null,
  player: PonderPlayer | null,
  boundsMin: Pos,
) {
  return useCallback(
    (positions: readonly Pos[]) => {
      if (!scene || !player) return
      scene.outliner.showCluster(
        "input",
        "log-hover",
        new Selection(
          positions.map(
            ([x, y, z]) => new BlockPos(x - boundsMin[0], y - boundsMin[1], z - boundsMin[2]),
          ),
        ),
      )
      player.invalidate()
    },
    [boundsMin, player, scene],
  )
}

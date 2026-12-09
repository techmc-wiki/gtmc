"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { BlockPos } from "@gtmc/ponder"
import { useEffect } from "react"

import type { PonderPlayer } from "@/lib/ponder/render/player"
import type { NodeAction } from "@/lib/ponder/sim/graph"
import { boxesOf } from "@/lib/ponder/sim/pick"

const ACTION_SLOT = "sim-actions"

export interface SimActionHintsProps {
  player: PonderPlayer
  /** Scene time; a seek rebuilds the scene's outlines, so the outline is reapplied on change. */
  time: number
  actions: readonly NodeAction[]
  boundsMin: Pos
}

/** Outlines the clickable blocks while a node waits for input. */
export function SimActionHints({ player, time, actions, boundsMin }: SimActionHintsProps): null {
  useEffect(() => {
    const scene = player.getScene()
    const blocks = actions.flatMap((action) =>
      boxesOf(action, boundsMin).map(({ min }) => new BlockPos(min[0], min[1], min[2])),
    )
    scene.outliner.showCluster("output", ACTION_SLOT, blocks)
    player.invalidate()
    return () => {
      scene.outliner.showCluster("output", ACTION_SLOT, [])
      player.invalidate()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a seek rebuilds the scene and drops its outlines
  }, [player, actions, boundsMin, time])
  return null
}

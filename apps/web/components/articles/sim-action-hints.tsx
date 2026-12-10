"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import { BlockPos, TextWindowElement, Vec3 } from "@gtmc/ponder"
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

/** Outlines the clickable blocks and names them while a node waits for input. */
export function SimActionHints({ player, time, actions, boundsMin }: SimActionHintsProps): null {
  useEffect(() => {
    const scene = player.getScene()
    const blocks: BlockPos[] = []
    const labels: TextWindowElement[] = []
    for (const action of actions) {
      for (const { min } of boxesOf(action, boundsMin)) {
        blocks.push(new BlockPos(min[0], min[1], min[2]))
        const label = new TextWindowElement(`sim-action-${blocks.length - 1}`)
        label.text = action.action
        label.color = "var(--color-tech-signal)"
        label.pointAt = new Vec3(min[0] + 0.5, min[1] + 1, min[2] + 0.5)
        label.floatNear = true
        label.fade.startWithValue(1)
        scene.addElement(label)
        labels.push(label)
      }
    }
    scene.outliner.showCluster("output", ACTION_SLOT, blocks)
    player.invalidate()
    return () => {
      scene.outliner.showCluster("output", ACTION_SLOT, [])
      for (const label of labels) scene.removeElement(label)
      player.invalidate()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a seek rebuilds the scene and drops its outlines
  }, [player, actions, boundsMin, time])
  return null
}

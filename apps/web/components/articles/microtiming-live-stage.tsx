"use client"

import type { Pos } from "@gtmc/microtiming/wire"
import type { CameraView } from "@gtmc/ponder"
import { useMemo, useRef, useState } from "react"

import type { Hint, HintLabels } from "@/lib/microtiming/hints"
import type { PickableAction } from "@/lib/microtiming/pick"

import { MicrotimingActionHints, useLeavingActions } from "./microtiming-action-hints"
import { MicrotimingEventHints } from "./microtiming-event-hints"
import { MicrotimingParticleOverlay } from "./microtiming-particle-overlay"
import { MicrotimingViewControls } from "./microtiming-view-controls"
import PonderViewer from "./ponder-viewer"
import { useLiveActionPicking } from "./use-live-canvas-interactions"
import type { LiveSession } from "./use-microtiming-live"

interface LiveStageProps {
  overlayClass: string
  session: LiveSession
  expanded: boolean
  view: CameraView
  boundsMin: Pos
  hints: readonly Hint[] | null
  hintLabels: HintLabels
  stepIndex: number
}

/** The live scene with its picking, hint, and particle overlays. */
export function LiveStage({
  overlayClass,
  session,
  expanded,
  view,
  boundsMin,
  hints,
  hintLabels,
  stepIndex,
}: LiveStageProps) {
  const { source, player, canvas, particles } = session
  const scene = player?.getScene() ?? null
  const { actions, offered, onAction } = useLiveActionPicking({
    ready: session.ready,
    click: session.click,
    canvas,
    player,
    boundsMin,
    running: session.status.kind === "running",
    target: session.target,
  })
  const container = useRef<HTMLDivElement>(null)
  const [actionHintsHidden, setActionHintsHidden] = useState(false)
  const hintActions = useMemo(
    () =>
      actions.flatMap<PickableAction>((action) =>
        action.type === "door" && !action.half
          ? [
              { ...action, half: "lower" },
              { ...action, half: "upper" },
            ]
          : action,
      ),
    [actions],
  )
  const shownActions = useLeavingActions(offered && !actionHintsHidden ? hintActions : null)
  return (
    <div ref={container} className={overlayClass}>
      {source ? (
        <PonderViewer
          source={source}
          onPlayer={session.handlePlayer}
          onCanvas={session.handleCanvas}
          externalNavigation
          externalTimeline
          fill={expanded}
          autoPlay={false}
        />
      ) : (
        <div className="aspect-[4/3] w-full" />
      )}
      {session.status.kind !== "device-lost" ? (
        <MicrotimingViewControls
          containerRef={container}
          player={player}
          canvas={canvas}
          fullscreen={expanded}
          actionHints={
            offered
              ? { hidden: actionHintsHidden, toggle: () => setActionHintsHidden((h) => !h) }
              : null
          }
        />
      ) : null}
      <MicrotimingParticleOverlay
        canvas={canvas}
        scene={scene}
        view={view}
        core={null}
        position={-1}
        boundsMin={boundsMin}
        live={particles}
      />
      {hints !== null ? (
        <MicrotimingEventHints
          canvas={canvas}
          scene={scene}
          view={view}
          hints={hints}
          from={stepIndex}
          position={stepIndex}
          labels={hintLabels}
          boundsMin={boundsMin}
        />
      ) : null}
      {canvas && scene && shownActions.actions ? (
        <MicrotimingActionHints
          canvas={canvas}
          scene={scene}
          view={view}
          actions={shownActions.actions}
          boundsMin={boundsMin}
          onAction={onAction}
          leaving={shownActions.leaving}
        />
      ) : null}
    </div>
  )
}

"use client"

import type { PlayMode } from "@gtmc/microtiming/ponder"
import type { Step } from "@gtmc/microtiming/wire"
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react"

import { IconButton } from "@/components/ui/icon-button"
import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import type { ActiveRun } from "@/lib/ponder/sim/playback"

import { PonderTimeline } from "./ponder-timeline"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

export interface TransportCursor {
  readonly tickLabel: string
  readonly stage: string | null
  readonly position: string
  /** Position in the current mode: the tick index, or the step ordinal in event mode. */
  readonly ordinal: number
  readonly steps: readonly { readonly index: number; readonly step: Step }[]
  readonly previous: (() => void) | null
  readonly next: (() => void) | null
  readonly previousLabel: string
  readonly nextLabel: string
}

interface TransportBarProps {
  snapshot: PonderPlayerSnapshot | null
  canPlay: boolean
  label: Translate
  playPause: () => void
  reset: () => void
  player: PonderPlayer | null
  mode: PlayMode
  switchMode: (next: PlayMode) => void
  activeRun: ActiveRun | null
  seekTick: (tick: number) => void
  seekStep: (index: number) => void
  /** Null where the browser has no fullscreen for elements (iPhone Safari). */
  fullscreen: { active: boolean; toggle: () => void } | null
  cursor: TransportCursor
}

export function TransportBar(props: TransportBarProps) {
  const { label, cursor, mode, fullscreen } = props
  const playing = props.snapshot?.playing ?? false
  const runLabel = label("controls.run", "Simulation run")

  return (
    <div className="border-tech-line flex flex-wrap items-center gap-1 border-t px-2 py-2">
      <IconButton
        className="size-7"
        label={playing ? label("controls.pause", "Pause") : label("controls.play", "Play")}
        onClick={props.playPause}
        disabled={!props.canPlay}>
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </IconButton>
      <IconButton
        className="size-7"
        label={label("controls.reset", "Reset")}
        onClick={props.reset}
        disabled={!props.player}>
        <RotateCcw aria-hidden />
      </IconButton>
      <IconButton
        className="size-7"
        label={cursor.previousLabel}
        onClick={cursor.previous ?? undefined}
        disabled={cursor.previous === null}>
        <ChevronLeft aria-hidden />
      </IconButton>
      <IconButton
        className="size-7"
        label={cursor.nextLabel}
        onClick={cursor.next ?? undefined}
        disabled={cursor.next === null}>
        <ChevronRight aria-hidden />
      </IconButton>

      <div className="min-w-40 flex-1 px-1">
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="text-tech-main-dark font-semibold tabular-nums">{cursor.tickLabel}</span>
          {cursor.stage === null ? null : (
            <span className="text-tech-main/75 truncate">{cursor.stage}</span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <span className="text-tech-main/60 tabular-nums">{cursor.position}</span>
            <ModeSwitch mode={mode} switchMode={props.switchMode} label={label} />
          </span>
        </div>
        <TransportTimeline {...props} runLabel={runLabel} />
      </div>

      {fullscreen ? (
        <IconButton
          className="ml-auto size-7"
          label={
            fullscreen.active
              ? label("controls.exitFullscreen", "Exit fullscreen")
              : label("controls.fullscreen", "Fullscreen")
          }
          onClick={fullscreen.toggle}>
          {fullscreen.active ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </IconButton>
      ) : null}
    </div>
  )
}

const MODES: readonly { mode: PlayMode; key: string; fallback: string }[] = [
  { mode: "tick", key: "controls.ticks", fallback: "ticks" },
  { mode: "event", key: "controls.events", fallback: "events" },
]

function ModeSwitch({
  mode,
  switchMode,
  label,
}: Pick<TransportBarProps, "mode" | "switchMode" | "label">) {
  return (
    <fieldset className="border-tech-line m-0 flex border p-0">
      <legend className="sr-only">{label("controls.mode", "Mode")}</legend>
      {MODES.map((entry) => (
        <button
          key={entry.mode}
          type="button"
          aria-pressed={mode === entry.mode}
          className="text-tech-main/70 hover:text-tech-signal aria-pressed:bg-tech-signal aria-pressed:text-tech-bg aria-pressed:hover:text-tech-bg px-2 py-0.5 tracking-wider uppercase transition-colors"
          onClick={() => switchMode(entry.mode)}>
          {label(entry.key, entry.fallback)}
        </button>
      ))}
    </fieldset>
  )
}

/** Always the slider's height, so the bar does not grow when a run starts. */
function TransportTimeline(props: TransportBarProps & { runLabel: string }) {
  const { activeRun, mode, cursor, runLabel, seekTick, seekStep } = props

  return (
    <div className="mt-1 flex h-6 items-center">
      {!activeRun ? (
        <div aria-hidden className="bg-tech-line/50 h-1 w-full" />
      ) : mode === "tick" ? (
        <PonderTimeline
          time={cursor.ordinal}
          totalTime={activeRun.core.frames.length}
          keyframes={[]}
          label={runLabel}
          onSeek={seekTick}
        />
      ) : (
        <PonderTimeline
          time={cursor.ordinal}
          totalTime={Math.max(cursor.steps.length - 1, 0)}
          keyframes={[]}
          label={runLabel}
          onSeek={(ordinal) => {
            const entry = cursor.steps[ordinal]
            if (entry) seekStep(entry.index)
          }}
        />
      )}
    </div>
  )
}

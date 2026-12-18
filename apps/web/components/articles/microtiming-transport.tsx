"use client"

import type { PlayMode } from "@gtmc/microtiming/ponder"
import {
  ChevronLeft,
  ChevronRight,
  Gauge,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react"
import { type ReactNode, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/shadcn/popover"
import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"

import { PonderTimeline } from "./ponder-timeline"
import { PLAYBACK_SPEEDS, type PlaybackSpeed } from "./use-microtiming-session"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

export interface TransportCursor {
  readonly tickLabel: string
  readonly stage: string | null
  readonly position: string
  /** Position in the current mode: the tick index, or the paced step ordinal in event mode. */
  readonly ordinal: number
  /** Last valid `ordinal`; `0` with no run on stage. */
  readonly length: number
  readonly seek: (ordinal: number) => void
  readonly previous: (() => void) | null
  readonly next: (() => void) | null
  readonly previousLabel: string
  readonly nextLabel: string
}

/** Mode and speed controls. */
interface PlaybackControlsProps {
  label: Translate
  mode: PlayMode
  switchMode: (next: PlayMode) => void
  speed: PlaybackSpeed
  setSpeed: (speed: PlaybackSpeed) => void
  /** Where the speed menu mounts; element fullscreen hides anything outside it. */
  portal: HTMLElement | null
}

interface TransportBarProps extends PlaybackControlsProps {
  snapshot: PonderPlayerSnapshot | null
  canPlay: boolean
  playPause: () => void
  reset: () => void
  player: PonderPlayer | null
  /** False while nothing plays: the timeline shows an empty track. */
  hasRun: boolean
  /** Null where the browser has no fullscreen for elements (iPhone Safari). */
  fullscreen: { active: boolean; toggle: () => void } | null
  cursor: TransportCursor
  /** Extra controls at the end of the bar. */
  children?: ReactNode
}

export function TransportBar(props: TransportBarProps) {
  const { label, cursor, fullscreen } = props
  const playing = props.snapshot?.playing ?? false

  return (
    <div className="border-tech-line flex flex-wrap items-center gap-1 border-t px-2 py-2">
      <ModeSwitch mode={props.mode} switchMode={props.switchMode} label={label} />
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

      {/* One row of fixed height: the labels sit beside the slider, so a run starting or
          ending never changes the bar's height. */}
      <div className="flex h-7 min-w-40 flex-1 items-center gap-2 px-1 font-mono text-xs whitespace-nowrap">
        {cursor.tickLabel === "" ? null : (
          <span className="text-tech-main-dark shrink-0 font-semibold tabular-nums">
            {cursor.tickLabel}
          </span>
        )}
        {cursor.stage === null ? null : (
          <span className="text-tech-main/75 max-w-28 shrink truncate">{cursor.stage}</span>
        )}
        <RunTimeline hasRun={props.hasRun} cursor={cursor} label={label} />
        {cursor.position === "" ? null : (
          <span className="text-tech-main/60 shrink-0 tabular-nums">{cursor.position}</span>
        )}
      </div>

      <SpeedSwitch
        speed={props.speed}
        setSpeed={props.setSpeed}
        portal={props.portal}
        label={label}
      />
      {fullscreen ? (
        <IconButton
          className="size-7"
          label={
            fullscreen.active
              ? label("controls.exitFullscreen", "Exit fullscreen")
              : label("controls.fullscreen", "Fullscreen")
          }
          onClick={fullscreen.toggle}>
          {fullscreen.active ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </IconButton>
      ) : null}
      {props.children}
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
}: Pick<PlaybackControlsProps, "mode" | "switchMode" | "label">) {
  return (
    <fieldset className="border-tech-line m-0 flex shrink-0 border p-0 font-mono text-xs">
      <legend className="sr-only">{label("controls.mode", "Mode")}</legend>
      {MODES.map((entry) => (
        <button
          key={entry.mode}
          type="button"
          aria-pressed={mode === entry.mode}
          className="text-tech-main/70 hover:text-tech-signal focus-visible:text-tech-signal aria-pressed:bg-tech-signal aria-pressed:text-tech-bg aria-pressed:hover:text-tech-bg px-2 py-1 tracking-[0.06em] whitespace-nowrap uppercase transition-colors outline-none"
          onClick={() => switchMode(entry.mode)}>
          {label(entry.key, entry.fallback)}
        </button>
      ))}
    </fieldset>
  )
}

const speedText = (speed: PlaybackSpeed): string => `${speed.toFixed(speed === 0.25 ? 2 : 1)}×`

function SpeedSwitch({
  speed,
  setSpeed,
  portal,
  label,
}: Pick<PlaybackControlsProps, "speed" | "setSpeed" | "portal" | "label">) {
  const [open, setOpen] = useState(false)
  const speedLabel = label("controls.speed", "Playback speed")

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`${speedLabel}: ${speedText(speed)}`}
            className="border-tech-line text-tech-main/75 hover:text-tech-signal focus-visible:text-tech-signal flex shrink-0 items-center gap-1.5 border px-2 py-1 font-mono text-xs tabular-nums transition-colors outline-none"
          />
        }>
        <Gauge aria-hidden className="size-3.5" />
        {speedText(speed)}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" container={portal} className="w-auto p-1">
        <fieldset className="m-0 flex flex-col border-0 p-0 font-mono text-xs">
          <legend className="sr-only">{speedLabel}</legend>
          {PLAYBACK_SPEEDS.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={speed === entry}
              className="text-tech-main/75 hover:bg-accent aria-pressed:text-tech-signal px-3 py-1 text-right tabular-nums outline-none aria-pressed:font-semibold"
              onClick={() => {
                setSpeed(entry)
                setOpen(false)
              }}>
              {speedText(entry)}
            </button>
          ))}
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}

/** Always the slider's height, so the bar does not grow when a run starts. */
function RunTimeline({
  hasRun,
  cursor,
  label,
}: {
  hasRun: boolean
  cursor: TransportCursor
  label: Translate
}) {
  return (
    <div className="flex h-6 min-w-0 flex-1 items-center">
      {!hasRun ? (
        <div aria-hidden className="bg-tech-line/50 h-1 w-full" />
      ) : (
        <PonderTimeline
          time={cursor.ordinal}
          totalTime={cursor.length}
          keyframes={[]}
          label={label("controls.run", "Simulation run")}
          onSeek={cursor.seek}
        />
      )}
    </div>
  )
}

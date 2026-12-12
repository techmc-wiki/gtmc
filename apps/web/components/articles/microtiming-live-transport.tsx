"use client"

import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/shadcn/button"

import type { LiveTimeline } from "./microtiming-live-track"
import { TransportBar } from "./microtiming-transport"
import type { LiveTranslate } from "./use-live-labels"
import type { LiveSession } from "./use-microtiming-live"

interface LiveTransportProps {
  label: LiveTranslate
  shell: HTMLDivElement | null
  session: LiveSession
  timeline: LiveTimeline
  seekStep: (index: number) => void
}

function stepNav({ session, timeline, seekStep }: LiveTransportProps) {
  const { target, oldest, newest, seek } = session
  const { cursor, previousStep, nextStep } = timeline
  const eventMode = session.mode === "event"
  if (session.status.kind !== "running" || (eventMode && target !== null)) {
    return { previous: null, next: null }
  }
  const previous =
    eventMode && previousStep !== undefined
      ? () => seekStep(previousStep)
      : cursor > oldest + (eventMode ? 1 : 0)
        ? () => seek(cursor - 1, eventMode ? "end" : undefined)
        : null
  const next =
    eventMode && nextStep !== undefined
      ? () => seekStep(nextStep)
      : cursor < newest
        ? () => seek(cursor + 1, eventMode ? "start" : undefined)
        : null
  return { previous, next }
}

/** The live transport bar: mode, speed, play state, and the tick timeline. */
export function LiveTransport(props: LiveTransportProps) {
  const t = useTranslations("ponderPlayback")
  const { label, shell, session, timeline } = props
  const {
    mode,
    speed,
    setSpeed,
    switchMode,
    playing,
    togglePlaying,
    reset,
    newest,
    target,
    history,
    seek,
  } = session
  const { cursor, start, end, ordinal, visibleLength, stageName } = timeline
  const running = session.status.kind === "running"
  const eventMode = mode === "event"
  const { previous, next } = stepNav(props)
  return (
    <TransportBar
      label={label}
      mode={mode}
      switchMode={(nextMode) => {
        if (nextMode !== mode) switchMode()
      }}
      speed={speed}
      setSpeed={setSpeed}
      portal={shell}
      playing={playing}
      canPlay={running && session.player !== null}
      playPause={togglePlaying}
      reset={reset}
      canReset={session.ready !== null && session.status.kind !== "opening"}
      hasRun={running && end > start}
      fullscreen={null}
      cursor={{
        tickLabel: t("stage.tick", { tick: cursor }),
        stage: eventMode && stageName !== null ? t(`stage.${stageName}`) : null,
        position:
          eventMode && visibleLength ? `${Math.max(ordinal, 0) + 1} / ${visibleLength}` : "",
        ordinal: cursor - start,
        length: end - start,
        seek: (offset) => seek(start + offset),
        previous,
        next,
        previousLabel: t(eventMode ? "event.previous" : "live.previousTick"),
        nextLabel: t(eventMode ? "event.next" : "live.nextTick"),
      }}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => seek(newest)}
        disabled={!running || (!history && target === null)}>
        {t("live.backToLatest")}
      </Button>
    </TransportBar>
  )
}

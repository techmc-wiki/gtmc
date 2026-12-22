"use client"

import type { LiveProjection } from "@gtmc/microtiming/live"
import { LEAD_TICKS } from "@gtmc/microtiming/ponder"
import {
  type RefObject,
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react"

import type { LiveStage } from "@/lib/ponder/live-stage"
import type { PonderPlayer } from "@/lib/ponder/render/player"

import {
  type LiveEvent,
  type LivePin,
  type LiveTrack,
  liveStepIndex,
} from "./microtiming-live-track"
import type { LiveSession } from "./use-microtiming-live"

interface LiveEventBoardProps {
  track: LiveTrack | null
  player: PonderPlayer | null
  stage: RefObject<LiveStage | null>
  locale: string
  seekEvent: LiveSession["seekEvent"]
}

/** Shows each new event on the stage and pins the step the reader lands on. */
export function useLiveEventBoard({
  track,
  player,
  stage,
  locale,
  seekEvent,
}: LiveEventBoardProps) {
  const [pin, setPin] = useState<LivePin | null>(null)
  const board = useRef<LiveTrack | null>(null)
  const selectedStep = useEffectEvent((previous: LiveTrack, time: number) =>
    liveStepIndex(previous, time, pin),
  )
  useLayoutEffect(() => {
    if (!track || !player || !stage.current) {
      board.current = null
      return
    }
    const { event } = track
    const previous = board.current
    let step: number | undefined
    if (previous?.event === event) {
      // The filter changes frame times, so carry the step across, not the old scene time.
      const selected = selectedStep(previous, player.getSnapshot().time)
      step = track.visible.findLast((index) => index <= selected)
    } else if (event.landing) {
      step = event.landing === "end" ? track.visible.at(-1) : track.visible[0]
    }
    const time = step === undefined ? LEAD_TICKS : track.frames[step]!
    stage.current.showEvent(
      event.cells,
      event.projection.core,
      track.localSteps,
      track.paced,
      locale,
    )
    seekEvent(time, false)
    setPin(step === undefined ? null : { event, step, time })
    board.current = track
  }, [locale, player, seekEvent, stage, track])

  const seekStep = useCallback(
    (step: number) => {
      if (!player || !track) return
      const time = track.frames[step]!
      seekEvent(time, true)
      setPin({ event: track.event, step, time })
    },
    [player, seekEvent, track],
  )
  return { pin, seekStep }
}

interface LiveEventFinishProps {
  event: LiveEvent | null
  track: LiveTrack | null
  player: PonderPlayer | null
  playing: boolean
  finishEvent: (projection: LiveProjection) => void
}

export function useLiveEventFinish({
  event,
  track,
  player,
  playing,
  finishEvent,
}: LiveEventFinishProps) {
  useLayoutEffect(() => {
    if (!event || !track || !player || !playing) return
    // A pause publishes synchronously, before React commits the paused session.
    // Start only once per scene so that notification cannot undo a user pause.
    let started = false
    const check = () => {
      const current = player.getSnapshot()
      if (current.status !== "ready") return
      if (current.finished) finishEvent(event.projection)
      else if (!started) {
        started = true
        player.play()
      }
    }
    check()
    return player.subscribe(check)
  }, [event, finishEvent, player, playing, track])
}

"use client"

import type { LiveProjection } from "@gtmc/microtiming/live"
import { LEAD_TICKS } from "@gtmc/microtiming/ponder"
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react"

import type { LiveStage } from "@/lib/ponder/live-stage"
import type { PonderPlayer } from "@/lib/ponder/render/player"

import type { LiveEvent, LivePin, LiveTrack } from "./microtiming-live-track"

interface LiveEventBoardProps {
  event: LiveEvent | null
  track: LiveTrack | null
  player: PonderPlayer | null
  stage: RefObject<LiveStage | null>
  locale: string
}

/** Shows each new event on the stage and pins the step the reader lands on. */
export function useLiveEventBoard({ event, track, player, stage, locale }: LiveEventBoardProps) {
  const [pin, setPin] = useState<LivePin | null>(null)
  const eventBoard = useRef<LiveEvent | null>(null)
  useEffect(() => {
    if (!event || !track || !player || !stage.current) return
    const { landing } = event
    const sameEvent = eventBoard.current === event
    const landingIndex =
      sameEvent || !landing
        ? undefined
        : landing === "end"
          ? track.visible.at(-1)
          : track.visible[0]
    const time = sameEvent
      ? player.getSnapshot().time
      : landingIndex === undefined
        ? LEAD_TICKS
        : track.frames[landingIndex]!
    stage.current.showEvent(
      event.cells,
      event.projection.core,
      track.localSteps,
      track.paced,
      locale,
    )
    if (time > LEAD_TICKS) player.seek(time)
    if (landingIndex !== undefined) setPin({ event, step: landingIndex, time })
    eventBoard.current = event
  }, [event, locale, player, stage, track])
  return { pin, setPin }
}

interface LiveSeekStepProps {
  player: PonderPlayer | null
  track: LiveTrack | null
  event: LiveEvent | null
  playing: boolean
  togglePlaying: () => void
  setPin: Dispatch<SetStateAction<LivePin | null>>
}

/** Jumps the player to a paced step, pausing live playback first. */
export function useLiveSeekStep({
  player,
  track,
  event,
  playing,
  togglePlaying,
  setPin,
}: LiveSeekStepProps) {
  return useCallback(
    (index: number) => {
      if (!player || !track || !event) return
      if (playing) togglePlaying()
      const target = track.frames[index]!
      player.seek(target)
      setPin({ event, step: index, time: target })
    },
    [event, player, playing, setPin, togglePlaying, track],
  )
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
  useEffect(() => {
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

import { eventFrames } from "@gtmc/microtiming/ponder"
import { buildQueueTimeline, type QueueTimeline, type Step } from "@gtmc/microtiming/wire"

import { buildHints, type Hint, hintVisible } from "@/lib/microtiming/hints"
import { buildLogLines, type LogFilter, type LogLine } from "@/lib/microtiming/log"
import { STAGE_OF_PHASE } from "@/lib/microtiming/stages"

import type { LiveSession } from "./use-microtiming-live"

/** One buffered tick from the live worker, as the session stores it for event mode. */
export type LiveEvent = NonNullable<LiveSession["event"]>

/** A step the reader jumped to: the landing step and the scene time it pinned. */
export interface LivePin {
  event: LiveEvent
  step: number
  time: number
}

/** The paced scene for one event: frames, hints, and the queue timeline. */
export interface LiveTrack {
  event: LiveEvent
  lines: LogLine[]
  paced: Set<number>
  visible: number[]
  localSteps: Step[]
  frames: number[]
  hints: Hint[]
  queue: QueueTimeline
}

/** The paced scene for one event under the current log filter. */
export function buildLiveTrack(event: LiveEvent, filter: LogFilter, lang: "zh" | "en"): LiveTrack {
  const { steps, view: trace } = event.projection
  const lines = buildLogLines(trace, steps, filter, lang)
  const paced = new Set<number>()
  for (const { step } of lines) {
    if (step !== null) paced.add(step)
  }
  const visible: number[] = []
  // Absolute ticks identify the displayed log rows; pacing only needs the tick within this scene.
  const localSteps = steps.map((step, index) => {
    if (paced.has(index)) visible.push(index)
    return { ...step, tick: step.tick - event.projection.tick + 1 }
  })
  return {
    event,
    lines,
    paced,
    visible,
    localSteps,
    frames: eventFrames(localSteps, paced),
    hints: buildHints(trace, steps).filter((hint) => hintVisible(hint, filter)),
    queue: buildQueueTimeline(event.queueSeed, steps, trace),
  }
}

/** The step shown at `time`: the pinned landing step while the scene time matches it. */
export function liveStepIndex(track: LiveTrack | null, time: number, pin: LivePin | null): number {
  if (!track) return -1
  if (pin && pin.event === track.event && pin.time === time) return pin.step
  return track.localSteps.findLastIndex(
    (step, index) => step.effective && track.frames[index]! <= time,
  )
}

/** Where the transport timeline stands: window, neighbours, and the current step's stage. */
export interface LiveTimeline {
  cursor: number
  start: number
  end: number
  previousStep: number | undefined
  nextStep: number | undefined
  ordinal: number
  visibleLength: number
  stageName: string | null
  currentTick: number | undefined
}

interface LiveTimelineProps {
  history: boolean
  target: number | null
  tick: number
  oldest: number
  newest: number
  track: LiveTrack | null
  steps: readonly Step[] | undefined
  stepIndex: number
  timelineTicks: number
}

export function liveTimeline({
  history,
  target,
  tick,
  oldest,
  newest,
  track,
  steps,
  stepIndex,
  timelineTicks,
}: LiveTimelineProps): LiveTimeline {
  const cursor = target ?? tick
  // The worker runs up to two ticks ahead, so `newest` flickers around the shown tick; at the live
  // edge the timeline ends at the shown tick instead.
  const end = history || target !== null ? newest : cursor
  const visible = track?.visible
  const currentStep = steps?.[stepIndex]
  return {
    cursor,
    start: Math.max(oldest, end - timelineTicks),
    end,
    previousStep: visible?.findLast((index) => index < stepIndex),
    nextStep: visible?.find((index) => index > stepIndex),
    ordinal: visible?.findLastIndex((index) => index <= stepIndex) ?? -1,
    visibleLength: visible?.length ?? 0,
    stageName: currentStep ? STAGE_OF_PHASE[currentStep.phase] : null,
    currentTick: currentStep?.tick,
  }
}

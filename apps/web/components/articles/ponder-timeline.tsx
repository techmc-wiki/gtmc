"use client"

import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider"
import { useCallback, useEffect, useRef } from "react"

export interface PonderTimelineProps {
  time: number
  totalTime: number
  keyframes: readonly number[]
  label: string
  onSeek: (tick: number) => void
}

export function PonderTimeline({ time, totalTime, keyframes, label, onSeek }: PonderTimelineProps) {
  const max = Math.max(totalTime, 1)
  const pendingRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)

  const flush = useCallback(() => {
    frameRef.current = null
    const pending = pendingRef.current
    if (pending === null) return
    pendingRef.current = null
    onSeek(pending)
  }, [onSeek])

  const handleValueChange = useCallback(
    (value: number | number[]) => {
      pendingRef.current = Array.isArray(value) ? value[0] : value
      if (frameRef.current === null) {
        frameRef.current = requestAnimationFrame(flush)
      }
    },
    [flush],
  )

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
      frameRef.current = null
      pendingRef.current = null
    },
    [],
  )

  return (
    <Slider
      value={time}
      min={0}
      max={max}
      step={1}
      onValueChange={handleValueChange}
      className="relative flex-1">
      <SliderControl className="flex h-6 flex-1 items-center">
        <SliderTrack className="bg-tech-line relative h-1 w-full">
          <SliderIndicator className="bg-tech-signal h-full" />
          {keyframes.map((keyframe, index) => (
            <span
              key={`${index}-${keyframe}`}
              aria-hidden
              className="bg-tech-main absolute top-1/2 h-2.5 w-px -translate-y-1/2"
              style={{ left: `${(keyframe / max) * 100}%` }}
            />
          ))}
          <SliderThumb
            aria-label={label}
            className="bg-tech-signal ring-tech-signal size-3 has-[:focus-visible]:ring-2"
          />
        </SliderTrack>
      </SliderControl>
    </Slider>
  )
}

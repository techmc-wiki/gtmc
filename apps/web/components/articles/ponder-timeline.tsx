"use client"

import { useCallback, useEffect, useRef } from "react"

import { Slider, SliderRange, SliderThumb, SliderTrack } from "@/components/ui/shadcn/slider"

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
    ([value]: number[]) => {
      pendingRef.current = value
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
      value={[time]}
      min={0}
      max={max}
      step={1}
      onValueChange={handleValueChange}
      className="h-6 flex-1">
      <SliderTrack className="bg-tech-line h-1">
        <SliderRange className="bg-tech-signal" />
        {keyframes.map((keyframe, index) => (
          <span
            key={`${index}-${keyframe}`}
            aria-hidden
            className="bg-tech-main absolute top-1/2 h-2.5 w-px -translate-y-1/2"
            style={{ left: `${(keyframe / max) * 100}%` }}
          />
        ))}
      </SliderTrack>
      <SliderThumb
        aria-label={label}
        className="bg-tech-signal ring-tech-signal size-3 has-[:focus-visible]:ring-2"
      />
    </Slider>
  )
}

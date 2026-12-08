"use client"
// Vendored from ReactBits (reactbits.dev/r/DotGrid-TS-TW), then adapted for GTMC:
// - respects prefers-reduced-motion (single static frame, no listeners)
// - rAF loop sleeps when the pointer is idle/away and when off-screen
// - devicePixelRatio capped at 2
// - global click-shock removed (restraint over spectacle)
import React, { useEffect, useMemo, useRef } from "react"

import { hexToRgb } from "@/components/dot-grid/geometry"
import { createDotGridRuntime } from "@/components/dot-grid/runtime"
import { cn } from "@/lib/cn"

export interface DotGridProps {
  dotSize?: number
  gap?: number
  baseColor?: string
  activeColor?: string
  proximity?: number
  speedTrigger?: number
  maxSpeed?: number
  returnDuration?: number
  className?: string
  style?: React.CSSProperties
}

const DotGrid: React.FC<DotGridProps> = ({
  dotSize = 16,
  gap = 32,
  baseColor = "#5227FF",
  activeColor = "#5227FF",
  proximity = 150,
  speedTrigger = 100,
  maxSpeed = 5000,
  returnDuration = 1.5,
  className = "",
  style,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const baseRgb = useMemo(() => hexToRgb(baseColor), [baseColor])
  const activeRgb = useMemo(() => hexToRgb(activeColor), [activeColor])

  const circlePath = useMemo(() => {
    if (typeof window === "undefined" || !window.Path2D) return null

    const p = new Path2D()
    p.arc(0, 0, dotSize / 2, 0, Math.PI * 2)
    return p
  }, [dotSize])

  useEffect(() => {
    const wrap = wrapperRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas || !circlePath) return
    const runtime = createDotGridRuntime({
      wrap,
      canvas,
      circlePath,
      dotSize,
      gap,
      baseColor,
      baseRgb,
      activeRgb,
      proximity,
      speedTrigger,
      maxSpeed,
      returnDuration,
    })
    return () => runtime?.dispose()
  }, [
    baseColor,
    baseRgb,
    activeRgb,
    circlePath,
    dotSize,
    gap,
    maxSpeed,
    proximity,
    returnDuration,
    speedTrigger,
  ])

  return (
    <section
      aria-hidden="true"
      className={cn("pointer-events-none relative h-full w-full", className)}
      style={style}>
      <div ref={wrapperRef} className="relative h-full w-full">
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      </div>
    </section>
  )
}

export default DotGrid

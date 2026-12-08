"use client"

import { useEffect, useRef } from "react"

import { cn } from "@/lib/cn"
import { getAtlasTexture, getSharedGpu } from "@/lib/gpu/shared"
import { loadPonderResources } from "@/lib/ponder/render/loader"
import { PonderRenderer } from "@/lib/ponder/render/renderer"

/**
 * A 32 CSS-pixel item render baked once from the shared atlas.
 * Icons are decorative: without a WebGPU device the canvas stays empty.
 */
export function PonderItemIcon({ item, className }: { item: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let renderer: PonderRenderer | null = null

    void (async () => {
      try {
        const [gpu, loaded] = await Promise.all([getSharedGpu(), loadPonderResources()])
        if (cancelled) return
        const atlas = getAtlasTexture(gpu, "ponder", loaded.atlas)
        // The renderer owns a WebGPU context, so it gets its own scratch canvas;
        // the icon canvas stays available for renderItemIcon's 2D blit.
        const scratch = canvas.ownerDocument.createElement("canvas")
        scratch.width = 32
        scratch.height = 32
        renderer = new PonderRenderer(gpu, scratch, atlas.texture, atlas.sampler, loaded.resources)
        renderer.renderItemIcon(canvas, item)
      } catch (error) {
        // A decorative icon on a browser without WebGPU stays blank.
        if (!cancelled && typeof navigator !== "undefined" && navigator.gpu) {
          console.error("Ponder item icon:", error)
        }
      }
    })()

    return () => {
      cancelled = true
      renderer?.dispose()
    }
  }, [item])

  return (
    <canvas
      ref={canvasRef}
      width={32}
      height={32}
      aria-hidden
      className={cn("block shrink-0", className)}
    />
  )
}

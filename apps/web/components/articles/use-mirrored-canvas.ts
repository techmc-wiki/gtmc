import { type RefObject, useEffect, useRef } from "react"

export interface OverlaySize {
  width: number
  height: number
  dpr: number
}

const EMPTY_SIZE: OverlaySize = { width: 0, height: 0, dpr: 1 }

/**
 * Sizes an overlay canvas to the Ponder canvas, pixels at the device ratio.
 *
 * The overlay must be portalled into the Ponder canvas's parent with
 * `OVERLAY_CLASS`, so the browser keeps both boxes aligned through any layout
 * change; only the pixel size is tracked here. `redraw` runs after every
 * measurement so ref-driven draw loops can repaint at the new size.
 */
export function useMirroredCanvas(
  canvas: HTMLCanvasElement | null,
  overlayRef: RefObject<HTMLCanvasElement | null>,
  redraw: RefObject<() => void>,
): RefObject<OverlaySize> {
  const sizeRef = useRef(EMPTY_SIZE)

  useEffect(() => {
    const overlay = overlayRef.current
    if (!canvas || !overlay) return

    const measure = (): void => {
      // Same box the player projects into, so overlay pixels land on its blocks.
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const dpr = Math.max(1, window.devicePixelRatio || 1)
      const pixelWidth = Math.max(1, Math.round(width * dpr))
      const pixelHeight = Math.max(1, Math.round(height * dpr))
      if (overlay.width !== pixelWidth) overlay.width = pixelWidth
      if (overlay.height !== pixelHeight) overlay.height = pixelHeight
      sizeRef.current = { width, height, dpr }
      redraw.current()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    window.addEventListener("resize", measure, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [canvas, overlayRef, redraw])

  return sizeRef
}

export const OVERLAY_CLASS = "pointer-events-none absolute inset-0 size-full"

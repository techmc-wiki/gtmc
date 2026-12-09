import { type RefObject, useEffect, useRef, useState } from "react"

export interface OverlaySize {
  width: number
  height: number
  dpr: number
}

const EMPTY_SIZE: OverlaySize = { width: 0, height: 0, dpr: 1 }

export interface MirroredCanvas {
  /** Latest size, for draw loops that read refs. */
  readonly sizeRef: RefObject<OverlaySize>
  /** The same size as state, for overlays that redraw when it changes. */
  readonly size: OverlaySize
}

/**
 * Keeps an absolutely positioned overlay canvas on top of the Ponder canvas:
 * same CSS box, pixels at the device ratio.
 */
export function useMirroredCanvas(
  canvas: HTMLCanvasElement | null,
  overlayRef: RefObject<HTMLCanvasElement | null>,
): MirroredCanvas {
  const sizeRef = useRef(EMPTY_SIZE)
  const [size, setSize] = useState(EMPTY_SIZE)

  useEffect(() => {
    const overlay = overlayRef.current
    if (!canvas || !overlay) return

    const measure = (): void => {
      const rect = canvas.getBoundingClientRect()
      const anchor = overlay.offsetParent
      const base = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : null
      const width = Math.max(0, rect.width)
      const height = Math.max(0, rect.height)
      const dpr = Math.max(1, window.devicePixelRatio || 1)

      overlay.style.left = `${rect.left - (base?.left ?? 0)}px`
      overlay.style.top = `${rect.top - (base?.top ?? 0)}px`
      overlay.style.width = `${width}px`
      overlay.style.height = `${height}px`

      const pixelWidth = Math.max(1, Math.round(width * dpr))
      const pixelHeight = Math.max(1, Math.round(height * dpr))
      if (overlay.width !== pixelWidth) overlay.width = pixelWidth
      if (overlay.height !== pixelHeight) overlay.height = pixelHeight
      sizeRef.current = { width, height, dpr }
      setSize(sizeRef.current)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(canvas)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    window.addEventListener("resize", measure, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [canvas, overlayRef, sizeRef])

  return { sizeRef, size }
}

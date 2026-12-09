"use client"

import { IDENTITY_VIEW } from "@gtmc/ponder"
import { Focus } from "lucide-react"
import { useTranslations } from "next-intl"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Separator } from "@/components/ui/shadcn/separator"
import { cn } from "@/lib/cn"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import { attachViewGestures, type ViewGestures } from "@/lib/ponder/render/view-gestures"

const HINT_MS = 1600
const SWIPE_HINT_PX = 24
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 400
const COARSE_POINTER_QUERY = "(pointer: coarse)"
const TOUCH_HINT_CLASS =
  "border-tech-main/20 bg-surface-overlay/80 text-tech-main/80 rounded-sm border px-3 py-1.5 text-center text-xs shadow-sm backdrop-blur-md transition-[color,background-color,border-color,box-shadow] duration-300"
const HINT_NOTICE_CLASS =
  "border-tech-main/70 bg-surface-overlay text-tech-main shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-tech-main)_40%,transparent),0_0_14px_color-mix(in_oklab,var(--color-tech-main)_50%,transparent)]"

const emptySubscribe = () => () => {}
const emptySnapshot = () => null
const subscribeTouchPrimary = (onChange: () => void) => {
  const query = window.matchMedia(COARSE_POINTER_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** The ring that tells the reader the camera now owns their input. */
function ViewFocusRing({ engaged }: { engaged: boolean }): ReactNode {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 rounded-sm border-2 border-transparent transition-colors",
        engaged && "border-tech-main/70",
      )}
    />
  )
}

function ViewResetButton({ player, label }: { player: PonderPlayer; label: string }): ReactNode {
  return (
    <div className="border-tech-main/40 bg-surface-overlay/80 absolute top-3 right-3 z-20 border backdrop-blur-md">
      <IconButton className="size-7" label={label} onClick={() => player.setView(IDENTITY_VIEW)}>
        <Focus aria-hidden />
      </IconButton>
    </div>
  )
}

function ViewWheelHint({ text }: { text: string }): ReactNode {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="bg-surface-overlay/90 text-tech-main border-tech-main/40 border px-3 py-1.5 font-mono text-xs shadow-sm backdrop-blur-md">
        {text}
      </div>
    </div>
  )
}

interface ViewTouchHintProps {
  engaged: boolean
  /** A horizontal drag was just detected, so the idle hint points it out. */
  swiped: boolean
  labels: { active: string; exit: string; idle: string }
  onRelease: () => void
}

function ViewTouchHint({ engaged, swiped, labels, onRelease }: ViewTouchHintProps): ReactNode {
  const className = cn(TOUCH_HINT_CLASS, !engaged && swiped && HINT_NOTICE_CLASS)
  return (
    <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center font-mono">
      {engaged ? (
        <button
          type="button"
          className={cn(className, "pointer-events-auto cursor-pointer")}
          onClick={onRelease}>
          {labels.active}
          <span className="text-tech-main/50"> · </span>
          {labels.exit}
        </button>
      ) : (
        <div className={className}>{labels.idle}</div>
      )}
    </div>
  )
}

function ViewPointerHint({ active, engaged }: { active: boolean; engaged: boolean }): ReactNode {
  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 font-mono transition-opacity duration-300",
        active ? "opacity-90" : "opacity-60 group-hover/sim-view:opacity-90",
      )}>
      <div className="guide-line bg-surface-overlay/80 text-tech-main/80 flex items-center gap-4 rounded-sm border px-3 py-1.5 text-xs whitespace-nowrap shadow-sm backdrop-blur-md">
        <span className="flex items-center gap-1.5">
          <Kbd>Left</Kbd> Rotate
        </span>
        <Separator orientation="vertical" className="bg-tech-main/30 h-3 opacity-60" />
        <span className="flex items-center gap-1.5">
          <Kbd>Right</Kbd> Pan
        </span>
        <Separator orientation="vertical" className="bg-tech-main/30 h-3 opacity-60" />
        <span className="flex items-center gap-1.5">
          <Kbd>{engaged ? "Wheel" : "Click"}</Kbd> {engaged ? "Zoom" : "Enable zoom"}
        </span>
      </div>
    </div>
  )
}

export function SimViewControls({
  containerRef,
  canvas,
  player,
  fullscreen,
}: {
  containerRef: RefObject<HTMLDivElement | null>
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
  /** Fullscreen owns the screen, so wheel and touch go to the camera without a first click. */
  fullscreen: boolean
}): ReactNode {
  const hints = useTranslations("LitematicaViewer")
  const t = useTranslations("ponderPlayback.controls")
  const snapshot = useSyncExternalStore(
    player?.subscribe ?? emptySubscribe,
    player?.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  )
  const isTouch = useSyncExternalStore(
    subscribeTouchPrimary,
    () => window.matchMedia(COARSE_POINTER_QUERY).matches,
    () => false,
  )
  const [active, setActive] = useState(false)
  const [hint, setHint] = useState<"wheel" | "swipe" | null>(null)
  const activeRef = useRef(false)
  const gesturesRef = useRef<ViewGestures | null>(null)
  const updateActive = useCallback((next: boolean) => {
    activeRef.current = next
    gesturesRef.current?.setActive(next)
    setActive(next)
    if (next) setHint(null)
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !canvas || !player) return
    const gestures = attachViewGestures(canvas, player)
    gesturesRef.current = gestures
    gestures.setActive(activeRef.current)
    const controller = new AbortController()
    const { signal } = controller
    const touchPrimary = window.matchMedia(COARSE_POINTER_QUERY)
    container.classList.add("group/sim-view")
    let timer: number | undefined
    const fingers = new Set<number>()
    let tap: { id: number; x: number; y: number; time: number; moved: boolean } | null = null

    const showHint = (next: "wheel" | "swipe") => {
      setHint(next)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setHint(null), HINT_MS)
    }
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (event.pointerType !== "touch") {
          updateActive(true)
          return
        }
        fingers.add(event.pointerId)
        tap =
          fingers.size === 1 && !activeRef.current
            ? {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                time: event.timeStamp,
                moved: false,
              }
            : null
      },
      { signal, capture: true },
    )
    canvas.addEventListener(
      "pointermove",
      (event) => {
        if (tap?.id !== event.pointerId) return
        const dx = Math.abs(event.clientX - tap.x)
        const dy = Math.abs(event.clientY - tap.y)
        tap.moved ||= Math.hypot(dx, dy) > TAP_SLOP_PX
        if (dx >= SWIPE_HINT_PX && dx > dy) showHint("swipe")
      },
      { signal },
    )
    const endTouch = (event: PointerEvent) => {
      if (!fingers.delete(event.pointerId)) return
      const wasTap =
        tap?.id === event.pointerId &&
        !tap.moved &&
        !activeRef.current &&
        event.type === "pointerup" &&
        Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= TAP_SLOP_PX &&
        event.timeStamp - tap.time <= TAP_MAX_MS
      tap = null
      if (wasTap) updateActive(true)
    }
    canvas.addEventListener("pointerup", endTouch, { signal })
    canvas.addEventListener("pointercancel", endTouch, { signal })
    canvas.addEventListener("lostpointercapture", endTouch, { signal })
    canvas.addEventListener(
      "wheel",
      () => {
        if (!activeRef.current && !touchPrimary.matches) showHint("wheel")
      },
      { passive: true, signal },
    )
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (
          activeRef.current &&
          event.target instanceof Node &&
          !container.contains(event.target)
        ) {
          updateActive(false)
        }
      },
      { signal },
    )
    document.addEventListener(
      "keydown",
      (event) => {
        if (activeRef.current && event.key === "Escape") updateActive(false)
      },
      { signal },
    )
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) updateActive(false)
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
      controller.abort()
      container.classList.remove("group/sim-view")
      gesturesRef.current = null
      gestures.dispose()
    }
  }, [canvas, containerRef, player, updateActive])

  const engaged = active || fullscreen
  useEffect(() => {
    gesturesRef.current?.setActive(engaged)
  }, [engaged])

  if (!canvas || !player) return null
  const showReset = snapshot !== null && snapshot.view !== IDENTITY_VIEW
  const showWheelHint = !engaged && !isTouch && hint === "wheel"
  return (
    <>
      <ViewFocusRing engaged={engaged} />
      {showReset ? <ViewResetButton player={player} label={t("resetView")} /> : null}
      {showWheelHint ? <ViewWheelHint text={hints("wheelHint")} /> : null}
      {isTouch ? (
        <ViewTouchHint
          engaged={engaged}
          swiped={hint === "swipe"}
          labels={{
            active: hints("touchActiveHint"),
            exit: hints("touchExitHint"),
            idle: hints("touchHint"),
          }}
          onRelease={() => updateActive(false)}
        />
      ) : (
        <ViewPointerHint active={active} engaged={engaged} />
      )}
    </>
  )
}

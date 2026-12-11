"use client"

import { IDENTITY_VIEW } from "@gtmc/ponder"
import { Eye, EyeOff, RotateCcw } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useReducer, useRef, useSyncExternalStore } from "react"
import type { ReactNode, RefObject } from "react"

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

const VIEW_BUTTON_BOX = "border-tech-main/40 bg-surface-overlay/80 border backdrop-blur-md"
type ViewHint = "wheel" | "swipe"

/** Whether the camera owns the reader's input, and the hint the idle overlay shows. */
type ViewEngagement = { kind: "idle"; hint: ViewHint | null } | { kind: "engaged" }

type EngagementEvent =
  | { type: "engage" }
  | { type: "release" }
  | { type: "hint"; hint: ViewHint }
  | { type: "clearHint" }

const IDLE: ViewEngagement = { kind: "idle", hint: null }

/** Engaging clears any hint; hints and their clearing apply only while idle. */
function reduceEngagement(state: ViewEngagement, event: EngagementEvent): ViewEngagement {
  switch (event.type) {
    case "engage":
      return { kind: "engaged" }
    case "release":
      return IDLE
    case "hint":
      return state.kind === "idle" ? { kind: "idle", hint: event.hint } : state
    case "clearHint":
      return state.kind === "idle" ? IDLE : state
  }
}

const emptySubscribe = () => () => {}
const emptySnapshot = () => null
const subscribeTouchPrimary = (onChange: () => void) => {
  const query = window.matchMedia(COARSE_POINTER_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

function ViewTouchHint({
  engaged,
  swiped,
  labels,
  onRelease,
}: {
  engaged: boolean
  /** A horizontal drag was just detected, so the idle hint points it out. */
  swiped: boolean
  labels: { active: string; exit: string; idle: string }
  onRelease: () => void
}): ReactNode {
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
        active ? "opacity-90" : "opacity-60 group-hover/microtiming-view:opacity-90",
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

export function MicrotimingViewControls({
  containerRef,
  canvas,
  player,
  fullscreen,
  actionHints,
}: {
  containerRef: RefObject<HTMLDivElement | null>
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
  /** Fullscreen owns the screen, so wheel and touch go to the camera without a first click. */
  fullscreen: boolean
  /** Visibility of the clickable-block boxes; `null` while the stage offers no action. */
  actionHints: { hidden: boolean; toggle: () => void } | null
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
  const [engagement, dispatch] = useReducer(reduceEngagement, IDLE)
  const activeRef = useRef(false)
  const gesturesRef = useRef<ViewGestures | null>(null)
  const setActive = useCallback((next: boolean) => {
    activeRef.current = next
    gesturesRef.current?.setActive(next)
    dispatch(next ? { type: "engage" } : { type: "release" })
  }, [])
  const active = engagement.kind === "engaged"
  const hint = engagement.kind === "idle" ? engagement.hint : null
  const engaged = active || fullscreen

  useEffect(() => {
    const container = containerRef.current
    if (!container || !canvas || !player) return
    const gestures = attachViewGestures(canvas, player)
    gesturesRef.current = gestures
    gestures.setActive(activeRef.current)
    const controller = new AbortController()
    const { signal } = controller
    const touchPrimary = window.matchMedia(COARSE_POINTER_QUERY)
    container.classList.add("group/microtiming-view")
    const fingers = new Set<number>()
    let tap: PointerEvent | null = null
    let moved = false

    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (event.pointerType !== "touch") {
          setActive(true)
          return
        }
        fingers.add(event.pointerId)
        tap = fingers.size === 1 && !activeRef.current ? event : null
        moved = false
      },
      { signal, capture: true },
    )
    canvas.addEventListener(
      "pointermove",
      (event) => {
        if (tap?.pointerId !== event.pointerId) return
        const dx = Math.abs(event.clientX - tap.clientX)
        const dy = Math.abs(event.clientY - tap.clientY)
        moved ||= Math.hypot(dx, dy) > TAP_SLOP_PX
        if (dx >= SWIPE_HINT_PX && dx > dy) dispatch({ type: "hint", hint: "swipe" })
      },
      { signal },
    )
    const endTouch = (event: PointerEvent) => {
      if (!fingers.delete(event.pointerId)) return
      const hit =
        tap?.pointerId === event.pointerId &&
        !moved &&
        !activeRef.current &&
        event.type === "pointerup" &&
        Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY) <= TAP_SLOP_PX &&
        event.timeStamp - tap.timeStamp <= TAP_MAX_MS
      tap = null
      if (hit) setActive(true)
    }
    canvas.addEventListener("pointerup", endTouch, { signal })
    canvas.addEventListener("pointercancel", endTouch, { signal })
    canvas.addEventListener("lostpointercapture", endTouch, { signal })
    canvas.addEventListener(
      "wheel",
      () => {
        if (!activeRef.current && !touchPrimary.matches) dispatch({ type: "hint", hint: "wheel" })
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
          setActive(false)
        }
      },
      { signal },
    )
    document.addEventListener(
      "keydown",
      (event) => {
        if (activeRef.current && event.key === "Escape") setActive(false)
      },
      { signal },
    )
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) setActive(false)
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      controller.abort()
      container.classList.remove("group/microtiming-view")
      gesturesRef.current = null
      gestures.dispose()
    }
  }, [canvas, containerRef, player, setActive])

  useEffect(() => {
    gesturesRef.current?.setActive(engaged)
  }, [engaged])

  useEffect(() => {
    if (engagement.kind === "idle" && engagement.hint === null) return
    const timer = window.setTimeout(() => dispatch({ type: "clearHint" }), HINT_MS)
    return () => window.clearTimeout(timer)
  }, [engagement])

  if (!canvas || !player) return null
  const viewMoved = snapshot !== null && snapshot.view !== IDENTITY_VIEW
  const showWheelHint = !engaged && !isTouch && hint === "wheel"
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 rounded-sm border-2 border-transparent transition-colors",
          engaged && "border-tech-main/70",
        )}
      />
      <div className="absolute top-3 right-3 z-20 flex gap-2">
        {actionHints ? (
          <div className={VIEW_BUTTON_BOX}>
            <IconButton
              className="size-7"
              label={t(actionHints.hidden ? "showActionHints" : "hideActionHints")}
              aria-pressed={actionHints.hidden}
              onClick={actionHints.toggle}>
              {actionHints.hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            </IconButton>
          </div>
        ) : null}
        <div className={VIEW_BUTTON_BOX}>
          <IconButton
            className="size-7"
            label={t("resetView")}
            disabled={!viewMoved}
            onClick={() => player.setView(IDENTITY_VIEW)}>
            <RotateCcw aria-hidden />
          </IconButton>
        </div>
      </div>
      {showWheelHint ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="bg-surface-overlay/90 text-tech-main border-tech-main/40 border px-3 py-1.5 font-mono text-xs shadow-sm backdrop-blur-md">
            {hints("wheelHint")}
          </div>
        </div>
      ) : null}
      {isTouch ? (
        <ViewTouchHint
          engaged={engaged}
          swiped={hint === "swipe"}
          labels={{
            active: hints("touchActiveHint"),
            exit: hints("touchExitHint"),
            idle: hints("touchHint"),
          }}
          onRelease={() => setActive(false)}
        />
      ) : (
        <ViewPointerHint active={active} engaged={engaged} />
      )}
    </>
  )
}

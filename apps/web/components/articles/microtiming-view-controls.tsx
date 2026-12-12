"use client"

import { IDENTITY_VIEW } from "@gtmc/ponder"
import { Eye, EyeOff, RotateCcw, ScanEye } from "lucide-react"
import { useTranslations } from "next-intl"
import {
  Fragment,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import type { ReactNode, RefObject } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Separator } from "@/components/ui/shadcn/separator"
import { cn } from "@/lib/cn"
import { attachFreeCamera, type FreeCamera } from "@/lib/ponder/render/free-camera"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import { attachViewGestures, type ViewGestures } from "@/lib/ponder/render/view-gestures"

const HINT_MS = 1600
const SWIPE_HINT_PX = 24
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 400
const COARSE_POINTER_QUERY = "(pointer: coarse)"
const TOUCH_HINT_CLASS =
  "border-tech-main/20 bg-surface-overlay/80 text-tech-main/80 rounded-none border px-3 py-1.5 text-center text-xs shadow-sm backdrop-blur-md transition-[color,background-color,border-color,box-shadow] duration-300"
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
const subscribePointerLock = (onChange: () => void) => {
  document.addEventListener("pointerlockchange", onChange)
  return () => document.removeEventListener("pointerlockchange", onChange)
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

function HintKey({ label, instruction }: { label: string; instruction: string }): ReactNode {
  return (
    <span className="flex items-center gap-1.5">
      <Kbd>{label}</Kbd> {instruction}
    </span>
  )
}

function ViewPointerHint({
  active,
  engaged,
  free,
}: {
  active: boolean
  engaged: boolean
  /** Spectator flight, and whether the mouse is locked to the canvas. */
  free: { locked: boolean } | null
}): ReactNode {
  const keys = free
    ? free.locked
      ? [
          { label: "WASD", instruction: "Move" },
          { label: "Space", instruction: "Up" },
          { label: "Shift", instruction: "Down" },
          { label: "Esc", instruction: "Unlock" },
        ]
      : [{ label: "Click", instruction: "Lock mouse" }]
    : [
        { label: "Left", instruction: "Rotate" },
        { label: "Right", instruction: "Pan" },
        engaged
          ? { label: "Wheel", instruction: "Zoom" }
          : { label: "Click", instruction: "Enable zoom" },
      ]
  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 font-mono transition-opacity duration-300",
        active || free ? "opacity-90" : "opacity-60 group-hover/microtiming-view:opacity-90",
      )}>
      <div className="guide-line bg-surface-overlay/80 text-tech-main/80 flex items-center gap-4 rounded-none border px-3 py-1.5 text-xs whitespace-nowrap shadow-sm backdrop-blur-md">
        {keys.map((key, index) => (
          <Fragment key={key.label}>
            {index > 0 ? (
              <Separator orientation="vertical" className="bg-tech-main/30 h-3 opacity-60" />
            ) : null}
            <HintKey {...key} />
          </Fragment>
        ))}
      </div>
    </div>
  )
}

function useFreeCamera(canvas: HTMLCanvasElement | null, player: PonderPlayer | null) {
  const freeRef = useRef<FreeCamera | null>(null)
  const [free, setFree] = useState(false)
  const locked = useSyncExternalStore(
    subscribePointerLock,
    () => canvas !== null && document.pointerLockElement === canvas,
    () => false,
  )
  const exitFree = useCallback(() => {
    freeRef.current?.dispose()
    freeRef.current = null
    setFree(false)
  }, [])
  // A new canvas or player starts in the orbit view.
  useEffect(() => {
    if (canvas && player) return exitFree
  }, [canvas, player, exitFree])
  const toggleFree = useCallback(() => {
    if (!canvas || !player) return
    if (free) {
      exitFree()
    } else {
      freeRef.current = attachFreeCamera(canvas, player)
      setFree(true)
    }
  }, [canvas, player, free, exitFree])
  return { free, locked, exitFree, toggleFree }
}

function ViewToolbar({
  actionHints,
  canFly,
  free,
  viewMoved,
  onToggleFree,
  onReset,
}: {
  actionHints: { hidden: boolean; toggle: () => void } | null
  canFly: boolean
  free: boolean
  viewMoved: boolean
  onToggleFree: () => void
  onReset: () => void
}): ReactNode {
  const t = useTranslations("ponderPlayback.controls")
  return (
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
      {canFly ? (
        <div className={VIEW_BUTTON_BOX}>
          <IconButton
            className="size-7"
            label={t(free ? "exitFreeCamera" : "enterFreeCamera")}
            aria-pressed={free}
            onClick={onToggleFree}>
            <ScanEye aria-hidden />
          </IconButton>
        </div>
      ) : null}
      <div className={VIEW_BUTTON_BOX}>
        <IconButton
          className="size-7"
          label={t("resetView")}
          disabled={!viewMoved}
          onClick={onReset}>
          <RotateCcw aria-hidden />
        </IconButton>
      </div>
    </div>
  )
}

function WheelHint({ visible }: { visible: boolean }): ReactNode {
  const hints = useTranslations("LitematicaViewer")
  if (!visible) return null
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="bg-surface-overlay/90 text-tech-main border-tech-main/40 border px-3 py-1.5 font-mono text-xs shadow-sm backdrop-blur-md">
        {hints("wheelHint")}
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
  const { free, locked, exitFree, toggleFree } = useFreeCamera(canvas, player)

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
  const canFly = !isTouch && player.getScene().projection === "perspective"
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 rounded-none border-2 border-transparent transition-colors",
          engaged && "border-tech-main/70",
        )}
      />
      <ViewToolbar
        actionHints={actionHints}
        canFly={canFly}
        free={free}
        viewMoved={viewMoved}
        onToggleFree={toggleFree}
        onReset={() => {
          exitFree()
          player.setView(IDENTITY_VIEW)
        }}
      />
      <WheelHint visible={showWheelHint} />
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
        <ViewPointerHint active={active} engaged={engaged} free={free ? { locked } : null} />
      )}
    </>
  )
}

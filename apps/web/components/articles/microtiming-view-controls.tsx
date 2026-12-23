"use client"

import { IDENTITY_VIEW } from "@gtmc/ponder"
import { Eye, EyeOff, RotateCcw, ScanEye } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode, RefObject } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"
import { attachFreeCamera, type FreeCamera } from "@/lib/ponder/render/free-camera"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import { attachViewGestures, type ViewGestures } from "@/lib/ponder/render/view-gestures"

import { RedstoneDisplayCredit, RedstoneDisplayToggle } from "./redstone-display"
import { COARSE_POINTER_QUERY, useTouchPrimary, ViewerLegend } from "./viewer-hud"

const HINT_MS = 1600
const SWIPE_HINT_PX = 24
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 400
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
const subscribePointerLock = (onChange: () => void) => {
  document.addEventListener("pointerlockchange", onChange)
  return () => document.removeEventListener("pointerlockchange", onChange)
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
    <div className="border-border bg-overlay absolute top-2 right-2 z-20 flex max-w-[calc(100%-1rem)] flex-wrap justify-end border">
      <RedstoneDisplayToggle />
      {actionHints ? (
        <IconButton
          label={t(actionHints.hidden ? "showActionHints" : "hideActionHints")}
          aria-pressed={actionHints.hidden}
          onClick={actionHints.toggle}>
          {actionHints.hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </IconButton>
      ) : null}
      {canFly ? (
        <IconButton
          label={t(free ? "exitFreeCamera" : "enterFreeCamera")}
          aria-pressed={free}
          onClick={onToggleFree}>
          <ScanEye aria-hidden />
        </IconButton>
      ) : null}
      <IconButton label={t("resetView")} disabled={!viewMoved} onClick={onReset}>
        <RotateCcw aria-hidden />
      </IconButton>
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
  const snapshot = useSyncExternalStore(
    player?.subscribe ?? emptySubscribe,
    player?.getSnapshot ?? emptySnapshot,
    emptySnapshot,
  )
  const isTouch = useTouchPrimary()
  const [releasedFullscreen, setReleasedFullscreen] = useState(false)
  if (!fullscreen && releasedFullscreen) setReleasedFullscreen(false)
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
  const engaged = active || (fullscreen && !(isTouch && releasedFullscreen))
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
  const canFly = !isTouch && player.getScene().projection === "perspective"
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 rounded-none border-2 border-transparent transition-colors",
          engaged && "border-border-strong",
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
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex flex-wrap gap-2">
        <ViewerLegend
          className="bg-overlay max-w-full px-2 py-1"
          active={engaged}
          isTouch={isTouch}
          notice={hint !== null}
          flight={free ? { locked, descend: "downShift" } : null}
          onDone={() => {
            if (fullscreen) setReleasedFullscreen(true)
            setActive(false)
          }}
        />
        <RedstoneDisplayCredit className="ml-auto self-end" />
      </div>
    </>
  )
}

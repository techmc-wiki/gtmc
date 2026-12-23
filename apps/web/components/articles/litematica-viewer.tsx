"use client"

import {
  clampLayer,
  frameBox,
  gridSegments,
  type BlockBox,
  type LayerFilter,
} from "@gtmc/schematic/geometry"
import { SchematicMesher, schematicBox } from "@gtmc/schematic/mesh"
import type { MeshData } from "@gtmc/schematic/mesh-data"
import { SchematicRenderer } from "@gtmc/schematic/renderer"
import {
  ArrowRight,
  Focus,
  ListFilter,
  Maximize,
  Minimize,
  RotateCcw,
  ScanEye,
  X,
} from "lucide-react"
import { useTranslations } from "next-intl"
import type * as Nucleation from "nucleation"
import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/shadcn/popover"
import { Slider, SliderRange, SliderThumb, SliderTrack } from "@/components/ui/shadcn/slider"
import { cn } from "@/lib/cn"
import { getSharedGpu, onGpuLost } from "@/lib/gpu/shared"
import { getRedstoneDisplay, restoreRedstoneDisplay } from "@/lib/redstone-display/store"
import { useRedstoneDisplayPack } from "@/lib/redstone-display/use-redstone-display"
import { resolveSchematicAsset } from "@/lib/schematic/assets"
import { loadSchematicByFileName } from "@/lib/schematic/formats"
import { getSharedResourcePack } from "@/lib/schematic/pack"
import { ViewControls } from "@/lib/schematic/viewer-controls"
import { useTheme } from "@/lib/theme"

import { RedstoneDisplayCredit, RedstoneDisplayToggle } from "./redstone-display"
import { useTouchPrimary, ViewerLegend } from "./viewer-hud"

type NucleationModule = typeof Nucleation

const FOV = 50
const GRID_MARGIN = 2
/** Slices that meshed faster than this follow the slider live; slower ones apply on release. */
const LIVE_REMESH_BUDGET_MS = 40
const WHEEL_HINT_MS = 1600
/** Sideways travel that reads as an attempt to turn the model rather than scroll past it. */
const SWIPE_HINT_PX = 24
/** A touch counts as a tap, not a drag, within this distance and duration. */
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 400

type LoadState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "unsupported" }
  | { status: "device-lost" }
  | { status: "error"; reason: "FAILED" | "EMPTY" | "TOO_DETAILED" }

type LayerMode = "single" | "below"

export interface LitematicaViewerProps {
  url: string
  height?: string | number
}

interface Stage {
  renderer: SchematicRenderer
  controls: ViewControls
  invalidate: () => void
  setPaused: (paused: boolean) => void
}

/** What a new mesher needs when the textures change. One object per loaded schematic. */
interface MeshSource {
  nuc: NucleationModule
  schematic: InstanceType<NucleationModule["Schematic"]>
  /** The overlay last applied. A failed one counts too, so layer changes do not retry it. */
  overlay: Uint8Array | null
}

function hexToSrgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]
}

function useStage(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  clearColor: number,
  onLockChange: (locked: boolean) => void,
  onResize: (stage: Stage) => void,
  onStart: () => void,
  onUnavailable: () => void,
  onDeviceLost: () => void,
) {
  const stageRef = useRef<Stage | null>(null)
  const [ready, setReady] = useState(false)
  const clearColorRef = useRef(clearColor)
  useEffect(() => {
    clearColorRef.current = clearColor
  }, [clearColor])
  const onResizeRef = useRef(onResize)
  const onStartRef = useRef(onStart)
  const onUnavailableRef = useRef(onUnavailable)
  const onDeviceLostRef = useRef(onDeviceLost)
  useEffect(() => {
    onResizeRef.current = onResize
    onStartRef.current = onStart
    onUnavailableRef.current = onUnavailable
    onDeviceLostRef.current = onDeviceLost
  }, [onResize, onStart, onUnavailable, onDeviceLost])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let cancelled = false
    let stage: Stage | null = null
    let frameId = 0
    let paused = false

    const resize = () => {
      if (!stage) return
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width === 0 || height === 0) return
      stage.controls.setAspect(width / height)
      stage.invalidate()
      onResizeRef.current(stage)
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    const unsubscribeLost = onGpuLost(() => {
      stage?.setPaused(true)
      onDeviceLostRef.current()
    })

    void (async () => {
      if (!navigator.gpu) {
        onUnavailableRef.current()
        return
      }
      let gpu
      try {
        gpu = await getSharedGpu()
      } catch {
        onUnavailableRef.current()
        return
      }
      if (cancelled) return

      const renderer = new SchematicRenderer(gpu, canvas, {
        clearColor: [...hexToSrgb(clearColorRef.current), 1],
      })
      let dirty = true
      const invalidate = () => {
        dirty = true
      }
      const controls = new ViewControls(canvas, {
        onChange: invalidate,
        onLockChange,
        onStart: () => onStartRef.current(),
      })

      let lastFrame = performance.now()
      const loop = (now: number) => {
        frameId = requestAnimationFrame(loop)
        const delta = Math.min((now - lastFrame) / 1000, 0.1)
        lastFrame = now
        controls.update(delta)
        if (!dirty) return
        dirty = false
        renderer.render(controls.viewProjection, controls.position)
      }
      // An off-screen viewer stops waking the browser every frame, which phones feel in battery life.
      const setPaused = (next: boolean) => {
        if (paused === next) return
        paused = next
        lastFrame = performance.now()
        if (next) {
          cancelAnimationFrame(frameId)
          frameId = 0
        } else {
          frameId = requestAnimationFrame(loop)
        }
      }
      stage = { renderer, controls, invalidate, setPaused }
      stageRef.current = stage
      resize()
      frameId = requestAnimationFrame(loop)
      setReady(true)
    })()

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      resizeObserver.disconnect()
      unsubscribeLost()
      stage?.controls.dispose()
      stage?.renderer.dispose()
      stageRef.current = null
    }
  }, [canvasRef, onLockChange])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.renderer.setClearColor([...hexToSrgb(clearColor), 1])
    stage.invalidate()
  }, [clearColor])

  return { stageRef, ready }
}

function frameStage(stage: Stage, box: BlockBox, canvas: HTMLCanvasElement | null) {
  const aspect = canvas && canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 1
  const { target, position, distance } = frameBox(box, FOV, aspect)
  stage.controls.look(target, position, distance * 6)
}

function useSchematicViewer({ url, height = 400 }: LitematicaViewerProps) {
  const containerRef = useRef<HTMLElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mesherRef = useRef<SchematicMesher | null>(null)
  const sourceRef = useRef<MeshSource | null>(null)
  /** Layers of the mesh on screen. */
  const meshedFilterRef = useRef<LayerFilter>(null)
  const boxRef = useRef<BlockBox | null>(null)
  /** Set once the reader moves the camera; until then a resize re-frames the schematic. */
  const movedRef = useRef(false)

  const reframe = useCallback((stage: Stage, box: BlockBox) => {
    movedRef.current = false
    frameStage(stage, box, canvasRef.current)
  }, [])

  const onResize = useCallback((stage: Stage) => {
    if (boxRef.current && !movedRef.current) frameStage(stage, boxRef.current, canvasRef.current)
  }, [])

  const onStart = useCallback(() => {
    movedRef.current = true
  }, [])

  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const backgroundColor = isDark ? 0x101826 : 0xf5f4ef
  const gridColor = isDark ? 0x475569 : 0x94a3b8

  const [load, setLoad] = useState<LoadState>({ status: "loading" })
  const [box, setBox] = useState<BlockBox | null>(null)
  const [filter, setFilter] = useState<LayerFilter>(null)
  const [mode, setMode] = useState<LayerMode>("below")
  const [draftY, setDraftY] = useState(0)
  const [panelOpen, setPanelOpen] = useState(false)
  const [active, setActive] = useState(false)
  const [flyEnabled, setFlyEnabled] = useState(false)
  const [locked, setLocked] = useState(false)
  const [wheelHint, setWheelHint] = useState(false)
  /** A sideways swipe over an inactive viewer moved nothing; the legend says how to take control. */
  const [swipeHint, setSwipeHint] = useState(false)

  const isTouch = useTouchPrimary()
  const overlay = useRedstoneDisplayPack()
  const onUnavailable = useCallback(() => setLoad({ status: "unsupported" }), [])
  const onDeviceLost = useCallback(() => setLoad({ status: "device-lost" }), [])
  const { stageRef, ready: stageReady } = useStage(
    canvasRef,
    backgroundColor,
    setLocked,
    onResize,
    onStart,
    onUnavailable,
    onDeviceLost,
  )

  // Load, mesh the full schematic, and frame it.
  useEffect(() => {
    if (!stageReady) return
    let cancelled = false
    const controller = new AbortController()
    const asset = resolveSchematicAsset(url)

    void (async () => {
      const fail = (reason: "FAILED" | "EMPTY" | "TOO_DETAILED", error?: unknown) => {
        if (cancelled) return
        if (error) console.error("Litematica viewer:", error)
        setLoad({ status: "error", reason })
      }
      if (!asset) return fail("FAILED")

      let nuc: NucleationModule
      let bytes: Uint8Array
      try {
        // Keep the 16.9 MB WASM engine in a lazy chunk; this is its only entry point.
        const [module, response] = await Promise.all([
          import("nucleation"),
          fetch(asset.url, { signal: controller.signal }),
          restoreRedstoneDisplay(),
        ])
        if (!response.ok) throw new Error(`Failed to fetch schematic: ${response.status}`)
        nuc = module
        bytes = new Uint8Array(await response.arrayBuffer())
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return
        return fail("FAILED", error)
      }
      if (cancelled) return

      let mesher: SchematicMesher
      let source: MeshSource
      try {
        const fileName = asset.repoPath.split("/").pop() ?? asset.repoPath
        const schematic = loadSchematicByFileName(nuc, fileName, [...bytes])
        // Read the choice now; it may have changed while the engine was loading.
        const initialOverlay = getRedstoneDisplay().pack
        let pack
        try {
          pack = await getSharedResourcePack(nuc, initialOverlay)
        } catch (error) {
          if (!initialOverlay) throw error
          console.error("Litematica viewer: redstone display textures failed:", error)
          pack = await getSharedResourcePack(nuc, null)
        }
        const schematicBounds = schematicBox(schematic)
        if (!schematicBounds) return fail("EMPTY")
        source = { nuc, schematic, overlay: initialOverlay }
        mesher = new SchematicMesher(nuc, schematic, pack, schematicBounds)
      } catch (error) {
        return fail("FAILED", error)
      }
      if (cancelled) return

      let mesh: MeshData | null
      try {
        mesh = mesher.mesh(null)
        if (!mesh) return fail("EMPTY")
      } catch (error) {
        return fail("TOO_DETAILED", error)
      }
      const stage = stageRef.current
      if (cancelled || !stage) return

      mesherRef.current = mesher
      sourceRef.current = source
      meshedFilterRef.current = null
      boxRef.current = mesher.box
      stage.renderer.setMesh(mesh)
      reframe(stage, mesher.box)
      setBox(mesher.box)
      setFilter(null)
      setDraftY(mesher.box.maxY)
      setLoad({ status: "ready" })
    })()

    return () => {
      cancelled = true
      controller.abort()
      mesherRef.current = null
      sourceRef.current = null
      boxRef.current = null
    }
  }, [url, stageRef, reframe, stageReady])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !box) return
    stage.renderer.setGrid(gridSegments(box, GRID_MARGIN), hexToSrgb(gridColor))
    stage.invalidate()
  }, [box, gridColor, stageRef])

  // Re-mesh when the layers or the textures change, at most once per frame; the latest choice wins.
  // `box` is a new object after every load, so this also catches up with a switch made during one.
  const unavailable = load.status === "unsupported" || load.status === "device-lost"
  useEffect(() => {
    const source = sourceRef.current
    const drawnMesher = mesherRef.current
    if (!source || !drawnMesher || !box || unavailable) return
    if (source.overlay === overlay && meshedFilterRef.current === filter) return

    let cancelled = false
    const isStale = () => cancelled || sourceRef.current !== source
    const frame = requestAnimationFrame(() => {
      void (async () => {
        let mesher = drawnMesher
        if (source.overlay !== overlay) {
          try {
            const pack = await getSharedResourcePack(source.nuc, overlay)
            if (isStale()) return
            const next = new SchematicMesher(source.nuc, source.schematic, pack, box)
            // Cached for the call below. If this throws, the drawn mesher stays in charge.
            next.mesh(filter)
            mesher = next
          } catch (error) {
            if (isStale()) return
            console.error("Litematica viewer: failed to switch textures:", error)
          }
          source.overlay = overlay
          if (mesher === drawnMesher && meshedFilterRef.current === filter) return
        }

        let mesh: MeshData | null
        try {
          mesh = mesher.mesh(filter)
        } catch (error) {
          // Keep the last good mesh visible; meshing failures are WASM traps.
          console.error("Litematica viewer: failed to mesh layer range:", error)
          if (!isStale()) setLoad({ status: "error", reason: "TOO_DETAILED" })
          return
        }
        const stage = stageRef.current
        if (isStale() || !stage) return
        mesherRef.current = mesher
        meshedFilterRef.current = filter
        stage.renderer.setMesh(mesh)
        stage.invalidate()
        setLoad({ status: "ready" })
      })()
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [box, filter, overlay, unavailable, stageRef])

  // Wheel zoom only while the viewer is active, so article scrolling passes through.
  // OrbitControls hard-codes `touch-action: none`; relaxing it lets a finger scroll
  // the page over the canvas until the viewer is active.
  useEffect(() => {
    const canvas = canvasRef.current
    stageRef.current?.controls.setWheelZoom(active)
    if (canvas) canvas.style.touchAction = active ? "none" : "manipulation"
  }, [active, stageRef])

  // A finger only reaches the camera while the viewer is active, and only a tap
  // activates it. The capture-phase listener runs before OrbitControls' own
  // pointerdown listener on the canvas, which is too late to withhold a drag.
  const activeRef = useRef(active)
  useEffect(() => {
    activeRef.current = active
  }, [active])

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return
    const fingers = new Set<number>()
    let tap: { id: number; x: number; y: number; time: number } | null = null
    let hintTimer: number | undefined

    const onPointerDown = (event: PointerEvent) => {
      if (event.target !== canvas) return
      const controls = stageRef.current?.controls
      if (event.pointerType !== "touch") {
        controls?.beginGesture(event.pointerType, true)
        setActive(true)
        return
      }
      controls?.beginGesture("touch", activeRef.current)
      fingers.add(event.pointerId)
      tap =
        fingers.size === 1 && !activeRef.current
          ? { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
          : null
    }
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || tap?.id !== event.pointerId) return
      const dx = Math.abs(event.clientX - tap.x)
      const dy = Math.abs(event.clientY - tap.y)
      // Sideways over an inactive viewer moves nothing: the page has no sideways
      // scroll and the camera is withheld. Say how to take control instead.
      if (dx < SWIPE_HINT_PX || dx <= dy) return
      setSwipeHint(true)
      window.clearTimeout(hintTimer)
      hintTimer = window.setTimeout(() => setSwipeHint(false), WHEEL_HINT_MS)
    }
    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return
      const wasTap =
        tap?.id === event.pointerId &&
        event.type === "pointerup" &&
        Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= TAP_SLOP_PX &&
        event.timeStamp - tap.time <= TAP_MAX_MS
      fingers.delete(event.pointerId)
      tap = null
      if (!wasTap) return
      setActive(true)
      setSwipeHint(false)
    }

    container.addEventListener("pointerdown", onPointerDown, { capture: true })
    container.addEventListener("pointermove", onPointerMove)
    container.addEventListener("pointerup", onPointerEnd)
    container.addEventListener("pointercancel", onPointerEnd)
    return () => {
      container.removeEventListener("pointerdown", onPointerDown, { capture: true })
      container.removeEventListener("pointermove", onPointerMove)
      container.removeEventListener("pointerup", onPointerEnd)
      container.removeEventListener("pointercancel", onPointerEnd)
      window.clearTimeout(hintTimer)
    }
  }, [stageRef])

  // Scrolling the viewer out of sight ends the interaction, handing gestures back to the page.
  useEffect(() => {
    if (!stageReady) return
    const container = containerRef.current
    if (!container) return
    const observer = new IntersectionObserver(([entry]) => {
      stageRef.current?.setPaused(!entry.isIntersecting)
      if (entry.isIntersecting) return
      setActive(false)
      setPanelOpen(false)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [stageRef, stageReady])

  useEffect(() => {
    stageRef.current?.controls.setFlyEnabled(flyEnabled)
  }, [flyEnabled, stageRef])

  useEffect(() => {
    if (!active) return
    const container = containerRef.current
    const onPointerDown = (event: PointerEvent) => {
      if (container && event.target instanceof Node && container.contains(event.target)) return
      setActive(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape dismisses the layer popover or releases pointer lock first.
      if (event.key === "Escape" && !panelOpen && !document.pointerLockElement) setActive(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [active, panelOpen])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || active || isTouch) return
    let timer: number | undefined
    const onWheel = () => {
      setWheelHint(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setWheelHint(false), WHEEL_HINT_MS)
    }
    canvas.addEventListener("wheel", onWheel, { passive: true })
    return () => {
      canvas.removeEventListener("wheel", onWheel)
      window.clearTimeout(timer)
      setWheelHint(false)
    }
  }, [active, isTouch])

  const onCanvasClick = useCallback(() => {
    if (flyEnabled) stageRef.current?.controls.requestLock()
  }, [flyEnabled, stageRef])

  const toggleFly = useCallback(() => {
    const next = !flyEnabled
    setFlyEnabled(next)
    if (!next) return
    setActive(true)
    setPanelOpen(false)
    // Enable flight synchronously so the lock request stays inside this click's gesture.
    const controls = stageRef.current?.controls
    controls?.setFlyEnabled(true)
    controls?.requestLock()
  }, [flyEnabled, stageRef])

  const exitFly = useCallback(() => {
    setFlyEnabled(false)
    stageRef.current?.controls.setFlyEnabled(false)
  }, [stageRef])

  const exitInteraction = useCallback(() => {
    setActive(false)
    setPanelOpen(false)
  }, [])

  const resetView = useCallback(() => {
    const stage = stageRef.current
    if (!stage || !box) return
    exitFly()
    reframe(stage, box)
  }, [box, stageRef, reframe, exitFly])

  const changeDraftLayer = useCallback(
    (y: number) => {
      const mesher = mesherRef.current
      if (!box || !mesher) return
      const layer = clampLayer(box, y)
      setDraftY(layer)
      const next = { mode, y: layer }
      if (mesher.has(next) || mesher.lastMeshMs <= LIVE_REMESH_BUDGET_MS) setFilter(next)
    },
    [box, mode],
  )

  const commitDraftLayer = useCallback(
    (y: number) => {
      setFilter((current) => (current?.y === y && current.mode === mode ? current : { mode, y }))
    },
    [mode],
  )

  const changeMode = useCallback(
    (next: LayerMode) => {
      setMode(next)
      setFilter((current) => (current?.mode === next ? current : { mode: next, y: draftY }))
    },
    [draftY],
  )

  const showAllLayers = useCallback(() => {
    setFilter(null)
    if (box) setDraftY(box.maxY)
  }, [box])

  const canvasStyle: CSSProperties = {
    height: typeof height === "number" ? `${height}px` : height,
  }

  return {
    active,
    box,
    canvasRef,
    canvasStyle,
    changeDraftLayer,
    changeMode,
    commitDraftLayer,
    containerRef,
    draftY,
    exitFly,
    exitInteraction,
    filter,
    flyEnabled,
    isTouch,
    load,
    locked,
    mode,
    onCanvasClick,
    panelOpen,
    resetView,
    setPanelOpen,
    showAllLayers,
    toggleFly,
    swipeHint,
    wheelHint,
  }
}

export default function LitematicaViewer(props: LitematicaViewerProps) {
  const {
    active,
    box,
    canvasRef,
    canvasStyle,
    changeDraftLayer,
    changeMode,
    commitDraftLayer,
    containerRef,
    draftY,
    exitFly,
    exitInteraction,
    filter,
    flyEnabled,
    isTouch,
    load,
    locked,
    mode,
    onCanvasClick,
    panelOpen,
    resetView,
    setPanelOpen,
    showAllLayers,
    toggleFly,
    swipeHint,
    wheelHint,
  } = useSchematicViewer(props)
  const t = useTranslations("LitematicaViewer")
  const actions = useTranslations("IconActions")
  const layerCount = box ? box.maxY - box.minY + 1 : 0
  const unavailable = load.status === "unsupported" || load.status === "device-lost"
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const onFullscreenChange = () => {
      const isFullscreen = document.fullscreenElement === container
      setFullscreen(isFullscreen)
      // Leaving fullscreen must not strand the pointer in first-person flight.
      if (!isFullscreen) exitFly()
    }
    document.addEventListener("fullscreenchange", onFullscreenChange)
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange)
      if (document.fullscreenElement === container) void document.exitFullscreen()
    }
  }, [containerRef, exitFly])

  // On phones without element fullscreen, expand in the page instead.
  useEffect(() => {
    if (unavailable || !fullscreen || document.fullscreenEnabled) return
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = "hidden"
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || panelOpen || document.pointerLockElement) return
      setFullscreen(false)
      exitFly()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      root.style.overflow = overflow
    }
  }, [unavailable, fullscreen, panelOpen, exitFly])

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    if (!document.fullscreenEnabled) {
      if (fullscreen) exitFly()
      setFullscreen(!fullscreen)
      return
    }
    if (document.fullscreenElement === container) {
      void document.exitFullscreen()
      return
    }
    container.requestFullscreen().catch((error: unknown) => {
      console.error("Litematica viewer: fullscreen failed:", error)
    })
  }, [containerRef, fullscreen, exitFly])

  if (unavailable) {
    return (
      <figure key="unavailable" className="border-border bg-overlay my-8 w-full border px-4 py-6">
        <p className="type-ui text-muted-foreground" role="alert">
          {t(load.status === "unsupported" ? "webgpuUnavailable" : "deviceLost")}
        </p>
      </figure>
    )
  }

  return (
    <figure
      ref={containerRef}
      data-active={active || undefined}
      data-fullscreen={fullscreen || undefined}
      className="border-border bg-overlay data-[active]:border-border-strong my-8 flex w-full flex-col border data-[fullscreen]:fixed data-[fullscreen]:inset-0 data-[fullscreen]:z-50 data-[fullscreen]:my-0">
      <div className={cn("relative w-full", fullscreen && "min-h-0 flex-1")}>
        <canvas
          ref={canvasRef}
          aria-label={t("canvas")}
          className={cn(
            "focus-ring bg-background block w-full",
            fullscreen && "h-full",
            flyEnabled ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing",
          )}
          style={fullscreen ? undefined : canvasStyle}
          tabIndex={0}
          onClick={onCanvasClick}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return
            event.preventDefault()
            onCanvasClick()
          }}
          onContextMenu={(event) => event.preventDefault()}
        />
        <ViewerStatus load={load} />
        <RedstoneDisplayCredit className="absolute right-2 bottom-2" />
      </div>

      <figcaption className="border-border @container flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2">
        {box ? (
          <span className="mono-label text-muted-foreground tabular-nums">
            {t("dimensions", {
              width: box.maxX - box.minX + 1,
              height: layerCount,
              depth: box.maxZ - box.minZ + 1,
            })}
          </span>
        ) : null}
        {box || (isTouch && active) ? (
          <ViewerLegend
            className="order-last basis-full @xl:order-none @xl:flex-1"
            active={active}
            isTouch={isTouch}
            notice={wheelHint || swipeHint}
            flight={flyEnabled ? { locked, descend: "downC" } : null}
            onDone={exitInteraction}
          />
        ) : null}
        <div className="ml-auto flex max-w-full flex-wrap justify-end">
          <IconButton label={actions("resetView")} onClick={resetView} disabled={!box}>
            <Focus aria-hidden />
          </IconButton>
          <RedstoneDisplayToggle />
          {box && layerCount > 1 ? (
            <Popover open={panelOpen} onOpenChange={setPanelOpen}>
              <PopoverTrigger
                disabled={flyEnabled}
                render={
                  <IconButton label={actions("layerFilter")} aria-pressed={filter !== null} />
                }>
                <ListFilter aria-hidden />
              </PopoverTrigger>
              <LayerPanel
                box={box}
                draftY={draftY}
                filter={filter}
                mode={mode}
                onCommit={commitDraftLayer}
                onDraftChange={changeDraftLayer}
                onModeChange={changeMode}
                onShowAll={showAllLayers}
              />
            </Popover>
          ) : null}
          {isTouch ? null : (
            <IconButton
              label={flyEnabled ? actions("exitFly") : actions("enterFly")}
              aria-pressed={flyEnabled}
              onClick={toggleFly}
              disabled={!box}>
              {flyEnabled ? <X aria-hidden /> : <ScanEye aria-hidden />}
            </IconButton>
          )}
          <IconButton
            label={fullscreen ? actions("exitFullscreen") : actions("enterFullscreen")}
            onClick={toggleFullscreen}>
            {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
          </IconButton>
        </div>
      </figcaption>
    </figure>
  )
}

type VisibleLoadState = Exclude<LoadState, { status: "unsupported" } | { status: "device-lost" }>

const errorMessages = {
  FAILED: "failed",
  TOO_DETAILED: "tooDetailed",
  EMPTY: "empty",
} as const

function ViewerStatus({ load }: { load: VisibleLoadState }) {
  const t = useTranslations("LitematicaViewer")
  if (load.status === "ready") return null
  return (
    <div
      role={load.status === "loading" ? "status" : "alert"}
      className="type-ui text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center">
      {load.status === "loading" ? t("loading") : t(errorMessages[load.reason])}
    </div>
  )
}

interface LayerPanelProps {
  box: BlockBox
  draftY: number
  filter: LayerFilter
  mode: LayerMode
  onCommit: (y: number) => void
  onDraftChange: (y: number) => void
  onModeChange: (mode: LayerMode) => void
  onShowAll: () => void
}

function LayerPanel({
  box,
  draftY,
  filter,
  mode,
  onCommit,
  onDraftChange,
  onModeChange,
  onShowAll,
}: LayerPanelProps) {
  const t = useTranslations("LitematicaViewer")
  const actions = useTranslations("IconActions")
  const layerCount = box.maxY - box.minY + 1
  const pending = filter?.y !== draftY && (filter !== null || draftY !== box.maxY)
  const layerLabel = (y: number) => t("layer", { layer: y - box.minY + 1, count: layerCount })

  return (
    <PopoverContent
      side="top"
      align="end"
      className="border-border max-h-(--available-height) max-w-(--available-width) overflow-auto p-3 shadow-none">
      <PopoverTitle className="sr-only">{actions("layerFilter")}</PopoverTitle>
      <div className="mono-label flex items-center justify-between gap-2 tabular-nums">
        <span>
          {filter ? layerLabel(filter.y) : t("allLayers", { count: layerCount })}
          {pending ? (
            <span className="text-muted-foreground ml-2 inline-flex items-center gap-1">
              <ArrowRight aria-hidden="true" className="size-3 shrink-0" />
              {draftY - box.minY + 1}
            </span>
          ) : null}
        </span>
        <IconButton label={actions("resetLayers")} onClick={onShowAll} disabled={!filter}>
          <RotateCcw aria-hidden />
        </IconButton>
      </div>
      <div className="flex flex-wrap gap-2">
        {(["single", "below"] as const).map((value) => (
          <Button
            key={value}
            variant={mode === value ? "default" : "outline"}
            size="sm"
            className="min-h-11 flex-1 whitespace-normal"
            aria-pressed={mode === value}
            onClick={() => onModeChange(value)}>
            {actions(value === "single" ? "singleLayer" : "layersBelow")}
          </Button>
        ))}
      </div>
      <Slider
        min={box.minY}
        max={box.maxY}
        step={1}
        value={draftY}
        format={layerLabel}
        onValueChange={onDraftChange}
        onValueCommit={onCommit}
        className="cursor-ew-resize [&>[data-slot=slider-control]]:min-h-11">
        <SliderTrack className="bg-border-control h-1">
          <SliderRange className="bg-info" />
          <SliderThumb aria-label={actions("layerFilter")} className="bg-info size-4" />
        </SliderTrack>
      </Slider>
    </PopoverContent>
  )
}

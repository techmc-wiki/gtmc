"use client"

import {
  Focus,
  Layers,
  Layers2,
  LogOut,
  Maximize,
  Minimize,
  RotateCcw,
  ScanEye,
  Square,
} from "lucide-react"
import { useTranslations } from "next-intl"
import type * as Nucleation from "nucleation"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react"
import * as THREE from "three"

import { IconButton } from "@/components/ui/icon-button"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Separator } from "@/components/ui/shadcn/separator"
import { cn } from "@/lib/cn"
import { resolveSchematicAsset } from "@/lib/schematic/assets"
import { loadSchematicByFileName } from "@/lib/schematic/formats"
import { getSharedResourcePack } from "@/lib/schematic/pack"
import { ViewControls } from "@/lib/schematic/viewer-controls"
import {
  clampLayer,
  frameBox,
  gridSegments,
  type BlockBox,
  type LayerFilter,
} from "@/lib/schematic/viewer-geometry"
import {
  MESH_BLOCK_OFFSET,
  SchematicMesher,
  disposeObject,
  parseGlb,
  schematicBox,
} from "@/lib/schematic/viewer-mesh"
import { useTheme } from "@/lib/theme"

type NucleationModule = typeof Nucleation

const FOV = 50
const GRID_MARGIN = 2
/** Grid sits just under the bottom block faces so lines never z-fight with them. */
const GRID_DEPTH_OFFSET = 0.002
/** Slices that meshed faster than this follow the slider live; slower ones apply on release. */
const LIVE_REMESH_BUDGET_MS = 40
const WHEEL_HINT_MS = 1600
/** Sideways travel that reads as an attempt to turn the model rather than scroll past it. */
const SWIPE_HINT_PX = 24
/** A touch counts as a tap, not a drag, within this distance and duration. */
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 400
/** Phones ship 3× panels; rendering at full ratio triples fill cost for no visible gain here. */
const MAX_PIXEL_RATIO = 2
const COARSE_POINTER_QUERY = "(pointer: coarse)"
/**
 * Hint bar when a gesture moved nothing: the border takes the colour the
 * viewer's own border turns when active (`data-[active]:border-tech-main/70`),
 * with a 1px halo and a soft outer bloom in the same colour. Text stays
 * `tech-main` at full strength.
 */
const HINT_NOTICE_CLASS =
  "border-tech-main/70 bg-surface-overlay text-tech-main shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-tech-main)_40%,transparent),0_0_14px_color-mix(in_oklab,var(--color-tech-main)_50%,transparent)]"

type LoadState =
  | { status: "loading" }
  | { status: "ready" }
  | { status: "error"; reason: "FAILED" | "EMPTY" | "TOO_DETAILED" }

type LayerMode = "single" | "below"

export interface LitematicaViewerProps {
  url: string
  height?: string | number
}

interface Stage {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: ViewControls
  meshRoot: THREE.Group
  invalidate: () => void
  setPaused: (paused: boolean) => void
}

function useStage(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  backgroundColor: number,
  onLockChange: (locked: boolean) => void,
  onResize: (stage: Stage) => void,
) {
  const stageRef = useRef<Stage | null>(null)
  const onResizeRef = useRef(onResize)
  useEffect(() => {
    onResizeRef.current = onResize
  }, [onResize])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // three's OrbitControls calls setPointerCapture/releasePointerCapture unguarded
    // (OrbitControls.js onPointerDown/onPointerUp); a pointercancel race makes the
    // pointerId inactive and the throw would abort its own drag setup mid-handler.
    const setPointerCapture = canvas.setPointerCapture.bind(canvas)
    canvas.setPointerCapture = (pointerId: number) => {
      try {
        setPointerCapture(pointerId)
      } catch {}
    }
    const releasePointerCapture = canvas.releasePointerCapture.bind(canvas)
    canvas.releasePointerCapture = (pointerId: number) => {
      try {
        releasePointerCapture(pointerId)
      } catch {}
    }

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight(0xffffff, 0x22262e, 1.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.4)
    sun.position.set(1, 1.6, 0.8)
    scene.add(sun)
    const meshRoot = new THREE.Group()
    meshRoot.position.setScalar(MESH_BLOCK_OFFSET)
    scene.add(meshRoot)

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2000)
    let dirty = true
    const invalidate = () => {
      dirty = true
    }
    const controls = new ViewControls(camera, canvas, {
      onChange: invalidate,
      onLockChange,
    })

    let lastFrame = performance.now()
    const loop = (now: number) => {
      const delta = Math.min((now - lastFrame) / 1000, 0.1)
      lastFrame = now
      controls.update(delta)
      if (!dirty) return
      dirty = false
      renderer.render(scene, camera)
    }
    // An off-screen viewer stops waking the browser every frame, which phones feel in battery life.
    const setPaused = (paused: boolean) => {
      lastFrame = performance.now()
      renderer.setAnimationLoop(paused ? null : loop)
    }
    renderer.setAnimationLoop(loop)
    const stage: Stage = { scene, camera, controls, meshRoot, invalidate, setPaused }

    const resize = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width === 0 || height === 0) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      invalidate()
      onResizeRef.current(stage)
    }
    resize()
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)

    stageRef.current = stage
    return () => {
      stageRef.current = null
      renderer.setAnimationLoop(null)
      resizeObserver.disconnect()
      controls.dispose()
      disposeObject(scene)
      renderer.dispose()
    }
  }, [canvasRef, onLockChange])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.scene.background = new THREE.Color(backgroundColor)
    stage.invalidate()
  }, [backgroundColor])

  return stageRef
}

function useTouchPrimary() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(COARSE_POINTER_QUERY)
      query.addEventListener("change", onChange)
      return () => query.removeEventListener("change", onChange)
    },
    () => window.matchMedia(COARSE_POINTER_QUERY).matches,
    () => false,
  )
}

function replaceMesh(stage: Stage, next: THREE.Object3D | null) {
  for (const child of stage.meshRoot.children) disposeObject(child)
  stage.meshRoot.clear()
  if (next) stage.meshRoot.add(next)
  stage.invalidate()
}

function setGrid(stage: Stage, box: BlockBox, color: number) {
  const previous = stage.scene.getObjectByName("schematic-grid")
  if (previous) {
    stage.scene.remove(previous)
    disposeObject(previous)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(gridSegments(box, GRID_MARGIN), 3))
  const grid = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }),
  )
  grid.name = "schematic-grid"
  grid.position.y = -GRID_DEPTH_OFFSET
  stage.scene.add(grid)
}

function frameStage(stage: Stage, box: BlockBox) {
  const { target, position, distance } = frameBox(box, FOV, stage.camera.aspect)
  stage.camera.far = Math.max(2000, distance * 20)
  stage.camera.updateProjectionMatrix()
  stage.controls.look(target, position, distance * 6)
}

function useSchematicViewer({ url, height = 400 }: LitematicaViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mesherRef = useRef<SchematicMesher | null>(null)
  const boxRef = useRef<BlockBox | null>(null)
  /** Set once the reader moves the camera; until then a resize re-frames the schematic. */
  const movedRef = useRef(false)

  const reframe = useCallback((stage: Stage, box: BlockBox) => {
    movedRef.current = false
    frameStage(stage, box)
  }, [])

  const onResize = useCallback((stage: Stage) => {
    if (boxRef.current && !movedRef.current) frameStage(stage, boxRef.current)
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
  const stageRef = useStage(canvasRef, backgroundColor, setLocked, onResize)

  // Load, mesh the full schematic, and frame it.
  useEffect(() => {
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
      try {
        const fileName = asset.repoPath.split("/").pop() ?? asset.repoPath
        const schematic = loadSchematicByFileName(nuc, fileName, [...bytes])
        const pack = await getSharedResourcePack(nuc)
        const schematicBounds = schematicBox(schematic)
        if (!schematicBounds) return fail("EMPTY")
        mesher = new SchematicMesher(nuc, schematic, pack, schematicBounds)
      } catch (error) {
        return fail("FAILED", error)
      }
      if (cancelled) return

      let group: THREE.Group
      try {
        const glb = mesher.mesh(null)
        if (!glb) return fail("EMPTY")
        group = await parseGlb(glb)
      } catch (error) {
        return fail("TOO_DETAILED", error)
      }
      const stage = stageRef.current
      if (cancelled || !stage) {
        disposeObject(group)
        return
      }

      mesherRef.current = mesher
      boxRef.current = mesher.box
      replaceMesh(stage, group)
      reframe(stage, mesher.box)
      setBox(mesher.box)
      setDraftY(mesher.box.maxY)
      setLoad({ status: "ready" })
    })()

    return () => {
      cancelled = true
      controller.abort()
      mesherRef.current = null
      boxRef.current = null
    }
  }, [url, stageRef, reframe])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !box) return
    setGrid(stage, box, gridColor)
    stage.invalidate()
  }, [box, gridColor, stageRef])

  // Re-mesh on layer changes, at most once per frame; the latest selection wins.
  const meshedFilterRef = useRef<LayerFilter>(null)
  useEffect(() => {
    const mesher = mesherRef.current
    if (!mesher || load.status === "loading") return
    if (meshedFilterRef.current === filter) return

    let cancelled = false
    const frame = requestAnimationFrame(() => {
      void (async () => {
        let group: THREE.Group | null = null
        try {
          const glb = mesher.mesh(filter)
          group = glb ? await parseGlb(glb) : null
        } catch (error) {
          // Keep the last good mesh visible; meshing failures are WASM traps.
          console.error("Litematica viewer: failed to mesh layer range:", error)
          if (!cancelled) setLoad({ status: "error", reason: "TOO_DETAILED" })
          return
        }
        const stage = stageRef.current
        if (cancelled || !stage) {
          if (group) disposeObject(group)
          return
        }
        meshedFilterRef.current = filter
        replaceMesh(stage, group)
        setLoad({ status: "ready" })
      })()
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [filter, load.status, stageRef])

  // Any camera drag or zoom marks the view as the reader's own.
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onStart = () => {
      movedRef.current = true
    }
    stage.controls.orbit.addEventListener("start", onStart)
    return () => stage.controls.orbit.removeEventListener("start", onStart)
  }, [stageRef])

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
  }, [stageRef])

  useEffect(() => {
    stageRef.current?.controls.setFlyEnabled(flyEnabled)
  }, [flyEnabled, stageRef])

  useEffect(() => {
    if (!active && !panelOpen) return
    const container = containerRef.current
    const onPointerDown = (event: PointerEvent) => {
      if (container && event.target instanceof Node && container.contains(event.target)) return
      setActive(false)
      setPanelOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // While locked, Escape belongs to the browser's pointer-lock exit.
      if (event.key !== "Escape" || document.pointerLockElement) return
      if (panelOpen) setPanelOpen(false)
      else setActive(false)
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

  const commitDraftLayer = useCallback(() => {
    if (!box) return
    setFilter((current) =>
      current?.y === draftY && current.mode === mode ? current : { mode, y: draftY },
    )
  }, [box, draftY, mode])

  const changeMode = useCallback((next: LayerMode) => {
    setMode(next)
    setFilter((current) => (current ? { mode: next, y: current.y } : current))
  }, [])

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
  const t = useTranslations("IconActions")
  const hints = useTranslations("LitematicaViewer")
  const layerCount = box ? box.maxY - box.minY + 1 : 0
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

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    // A rejected request (iframe permissions, iOS) leaves the inline view untouched.
    if (document.fullscreenElement === container) {
      void document.exitFullscreen()
      return
    }
    container.requestFullscreen().catch((error: unknown) => {
      console.error("Litematica viewer: fullscreen failed:", error)
    })
  }, [containerRef])

  return (
    <div
      ref={containerRef}
      data-active={active || undefined}
      data-fullscreen={fullscreen || undefined}
      className="group guide-line bg-tech-bg data-[active]:border-tech-main/70 relative my-8 w-full rounded-sm border-2 font-mono transition-colors data-[fullscreen]:my-0 data-[fullscreen]:rounded-none data-[fullscreen]:border-0">
      <div className="relative w-full group-data-[fullscreen]:h-full">
        <canvas
          ref={canvasRef}
          aria-label="Litematica schematic 3D viewer"
          className={cn(
            "block w-full outline-none",
            flyEnabled ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing",
          )}
          style={fullscreen ? { height: "100%" } : canvasStyle}
          onClick={onCanvasClick}
          onContextMenu={(event) => event.preventDefault()}
        />

        {box ? (
          <span className="text-tech-main/70 pointer-events-none absolute top-3 left-3 font-mono text-xs tracking-wide uppercase">
            {box.maxX - box.minX + 1}×{layerCount}×{box.maxZ - box.minZ + 1}
          </span>
        ) : null}

        {/* Actions float over the model; a touch viewport gets the gesture hint instead. */}
        <div className="border-tech-main/40 bg-surface-overlay/80 absolute top-3 right-3 z-20 hidden items-center border backdrop-blur-md md:flex">
          <IconButton className="size-7" label={t("resetView")} onClick={resetView} disabled={!box}>
            <Focus aria-hidden />
          </IconButton>
          {layerCount > 1 ? (
            <IconButton
              className="relative size-7"
              label={t("layerFilter")}
              aria-expanded={panelOpen}
              aria-pressed={filter !== null}
              onClick={() => setPanelOpen(!panelOpen)}
              disabled={flyEnabled}>
              <Layers aria-hidden />
              {filter ? (
                <span className="bg-tech-main absolute top-1 right-1 size-1.5 rounded-full" />
              ) : null}
            </IconButton>
          ) : null}
          {/* First-person flight needs pointer lock, which touch browsers do not provide. */}
          {isTouch ? null : (
            <IconButton
              className="size-7"
              label={flyEnabled ? t("exitFly") : t("enterFly")}
              aria-pressed={flyEnabled}
              onClick={toggleFly}
              disabled={!box}>
              {flyEnabled ? <LogOut aria-hidden /> : <ScanEye aria-hidden />}
            </IconButton>
          )}
          <IconButton
            className="size-7"
            label={fullscreen ? t("exitFullscreen") : t("enterFullscreen")}
            aria-pressed={fullscreen}
            onClick={toggleFullscreen}>
            {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
          </IconButton>
        </div>

        {panelOpen && box && !flyEnabled ? (
          <div className="absolute top-14 right-3 z-20">
            <LayerPanel
              box={box}
              draftY={draftY}
              filter={filter}
              isTouch={isTouch}
              mode={mode}
              onCommit={commitDraftLayer}
              onDraftChange={changeDraftLayer}
              onModeChange={changeMode}
              onShowAll={showAllLayers}
            />
          </div>
        ) : null}

        {load.status !== "ready" ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={cn(
                "border-tech-main/40 bg-surface-overlay/90 text-tech-main border px-3 py-1.5 text-xs font-bold tracking-wider shadow-sm backdrop-blur-md",
                load.status === "loading" && "animate-pulse",
              )}>
              {load.status === "loading"
                ? "LOADING_SCHEMATIC_"
                : load.reason === "TOO_DETAILED"
                  ? "SCHEMATIC TOO DETAILED — MESH LIMIT REACHED"
                  : load.reason === "EMPTY"
                    ? "SCHEMATIC IS EMPTY"
                    : "SCHEMATIC LOAD FAILED"}
            </div>
          </div>
        ) : null}

        {wheelHint ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="bg-surface-overlay/90 text-tech-main border-tech-main/40 border px-3 py-1.5 text-xs shadow-sm backdrop-blur-md">
              {hints("wheelHint")}
            </div>
          </div>
        ) : null}

        <ControlsHint
          active={active}
          flyEnabled={flyEnabled}
          isTouch={isTouch}
          locked={locked}
          notice={swipeHint}
          onExit={exitInteraction}
        />
      </div>
    </div>
  )
}

interface LayerPanelProps {
  box: BlockBox
  draftY: number
  filter: LayerFilter
  isTouch: boolean
  mode: LayerMode
  onCommit: () => void
  onDraftChange: (y: number) => void
  onModeChange: (mode: LayerMode) => void
  onShowAll: () => void
}

function LayerPanel({
  box,
  draftY,
  filter,
  isTouch,
  mode,
  onCommit,
  onDraftChange,
  onModeChange,
  onShowAll,
}: LayerPanelProps) {
  const t = useTranslations("IconActions")
  const layerCount = box.maxY - box.minY + 1
  const pending = filter?.y !== draftY && (filter !== null || draftY !== box.maxY)

  return (
    <div className="border-tech-main/60 bg-surface-overlay/90 text-tech-main w-[240px] border p-3 shadow-sm backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between text-xs font-bold">
        <span>
          {filter ? `LAYER ${filter.y - box.minY + 1} / ${layerCount}` : `ALL ${layerCount} LAYERS`}
          {pending ? (
            <span className="ml-2 text-[10px] opacity-70">→ {draftY - box.minY + 1}</span>
          ) : null}
        </span>
        <IconButton label={t("resetLayers")} onClick={onShowAll} disabled={filter === null}>
          <RotateCcw aria-hidden />
        </IconButton>
      </div>
      {/* Tooltips never show under a finger, so touch gets the mode names spelled out. */}
      <div className="border-tech-main/40 mb-3 flex border">
        <IconButton
          label={t("singleLayer")}
          aria-pressed={mode === "single"}
          onClick={() => onModeChange("single")}
          className="flex-1 gap-1.5">
          <Square aria-hidden />
          {isTouch ? <span className="text-xs">{t("singleLayerShort")}</span> : null}
        </IconButton>
        <IconButton
          label={t("layersBelow")}
          aria-pressed={mode === "below"}
          onClick={() => onModeChange("below")}
          className="flex-1 gap-1.5">
          <Layers2 aria-hidden />
          {isTouch ? <span className="text-xs">{t("layersBelowShort")}</span> : null}
        </IconButton>
      </div>
      <input
        type="range"
        min={box.minY}
        max={box.maxY}
        step={1}
        value={draftY}
        aria-label={t("layerFilter")}
        aria-valuetext={`${draftY - box.minY + 1} / ${layerCount}`}
        onChange={(event) => onDraftChange(Number(event.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
        data-litematica-layer-slider
        className="w-full cursor-ew-resize"
      />
    </div>
  )
}

function ControlsHint({
  active,
  flyEnabled,
  isTouch,
  locked,
  notice,
  onExit,
}: {
  active: boolean
  flyEnabled: boolean
  isTouch: boolean
  locked: boolean
  /** Something moved nothing, so the legend steps forward instead of a second message. */
  notice: boolean
  onExit: () => void
}) {
  const hints = useTranslations("LitematicaViewer")

  // Mouse and keyboard legends mean nothing under a finger; name the gestures instead.
  if (isTouch) {
    const boxed = cn(
      "border-tech-main/20 bg-surface-overlay/80 text-tech-main/80 rounded-sm border px-3 py-1.5 text-center text-xs shadow-sm backdrop-blur-md transition-[color,background-color,border-color,box-shadow] duration-300",
      // Same box, same copy: only colour changes, and it fades both ways.
      notice && HINT_NOTICE_CLASS,
    )
    return (
      <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center">
        {active ? (
          // A canvas that fills the screen leaves no outside to tap, so the hint is the exit.
          <button
            type="button"
            className={cn(boxed, "pointer-events-auto cursor-pointer")}
            onClick={onExit}>
            {hints("touchActiveHint")}
            <span className="text-tech-main/50"> · </span>
            {hints("touchExitHint")}
          </button>
        ) : (
          <div className={boxed}>{hints("touchHint")}</div>
        )}
      </div>
    )
  }

  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 transition-opacity duration-300",
        active || flyEnabled ? "opacity-90" : "opacity-60 group-hover:opacity-90",
      )}>
      <div className="guide-line bg-surface-overlay/80 text-tech-main/80 flex items-center gap-4 rounded-sm border px-3 py-1.5 text-xs whitespace-nowrap shadow-sm backdrop-blur-md">
        {flyEnabled ? (
          locked ? (
            <>
              <ControlKey label="WASD" instruction="Move" />
              <ControlDivider />
              <ControlKey label="SPACE" instruction="Up" />
              <ControlDivider />
              <ControlKey label="C" instruction="Down" />
              <ControlDivider />
              <ControlKey label="ESC" instruction="Unlock" />
            </>
          ) : (
            <ControlKey label="Click" instruction="Lock mouse" />
          )
        ) : (
          <>
            <ControlKey label="Left" instruction="Rotate" />
            <ControlDivider />
            <ControlKey label="Right" instruction="Pan" />
            <ControlDivider />
            {active ? (
              <ControlKey label="Wheel" instruction="Zoom" />
            ) : (
              <ControlKey label="Click" instruction="Enable zoom" />
            )}
          </>
        )}
      </div>
    </div>
  )
}

function ControlDivider() {
  return <Separator orientation="vertical" className="bg-tech-main/30 h-3 opacity-60" />
}

function ControlKey({ instruction, label }: { instruction: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <Kbd>{label}</Kbd> {instruction}
    </span>
  )
}

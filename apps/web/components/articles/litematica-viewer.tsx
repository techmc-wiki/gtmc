"use client"

import { Focus, Layers, Layers2, LogOut, RotateCcw, ScanEye, Square } from "lucide-react"
import { useTranslations } from "next-intl"
import type * as Nucleation from "nucleation"
import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react"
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
}

function useStage(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  backgroundColor: number,
  onLockChange: (locked: boolean) => void,
) {
  const stageRef = useRef<Stage | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // three's OrbitControls calls setPointerCapture unguarded (OrbitControls.js
    // onPointerDown); a pointercancel race makes the pointerId inactive and the
    // throw would abort its own drag setup mid-handler.
    const setPointerCapture = canvas.setPointerCapture.bind(canvas)
    canvas.setPointerCapture = (pointerId: number) => {
      try {
        setPointerCapture(pointerId)
      } catch {}
    }

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    renderer.setPixelRatio(window.devicePixelRatio)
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

    const resize = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width === 0 || height === 0) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      invalidate()
    }
    resize()
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)

    let lastFrame = performance.now()
    renderer.setAnimationLoop((now: number) => {
      const delta = Math.min((now - lastFrame) / 1000, 0.1)
      lastFrame = now
      controls.update(delta)
      if (!dirty) return
      dirty = false
      renderer.render(scene, camera)
    })

    stageRef.current = { scene, camera, controls, meshRoot, invalidate }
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
  const { target, position, distance } = frameBox(box, FOV)
  stage.camera.far = Math.max(2000, distance * 20)
  stage.camera.updateProjectionMatrix()
  stage.controls.look(target, position, distance * 6)
}

function useSchematicViewer({ url, height = 400 }: LitematicaViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mesherRef = useRef<SchematicMesher | null>(null)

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

  const stageRef = useStage(canvasRef, backgroundColor, setLocked)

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
      replaceMesh(stage, group)
      frameStage(stage, mesher.box)
      setBox(mesher.box)
      setDraftY(mesher.box.maxY)
      setLoad({ status: "ready" })
    })()

    return () => {
      cancelled = true
      controller.abort()
      mesherRef.current = null
    }
  }, [url, stageRef])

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

  // Wheel zoom only while the viewer is active, so article scrolling passes through.
  useEffect(() => {
    stageRef.current?.controls.setWheelZoom(active)
  }, [active, stageRef])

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
    if (!canvas || active) return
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
  }, [active])

  const activate = useCallback(() => setActive(true), [])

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

  const resetView = useCallback(() => {
    const stage = stageRef.current
    if (!stage || !box) return
    setFlyEnabled(false)
    stage.controls.setFlyEnabled(false)
    frameStage(stage, box)
  }, [box, stageRef])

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
    activate,
    box,
    canvasRef,
    canvasStyle,
    changeDraftLayer,
    changeMode,
    commitDraftLayer,
    containerRef,
    draftY,
    filter,
    flyEnabled,
    load,
    locked,
    mode,
    onCanvasClick,
    panelOpen,
    resetView,
    setPanelOpen,
    showAllLayers,
    toggleFly,
    wheelHint,
  }
}

export default function LitematicaViewer(props: LitematicaViewerProps) {
  const {
    active,
    activate,
    box,
    canvasRef,
    canvasStyle,
    changeDraftLayer,
    changeMode,
    commitDraftLayer,
    containerRef,
    draftY,
    filter,
    flyEnabled,
    load,
    locked,
    mode,
    onCanvasClick,
    panelOpen,
    resetView,
    setPanelOpen,
    showAllLayers,
    toggleFly,
    wheelHint,
  } = useSchematicViewer(props)
  const t = useTranslations("IconActions")
  const hints = useTranslations("LitematicaViewer")
  const layerCount = box ? box.maxY - box.minY + 1 : 0

  return (
    <div
      ref={containerRef}
      data-active={active || undefined}
      className="group guide-line bg-tech-bg data-[active]:border-tech-main/70 relative my-8 w-full rounded-sm border-2 font-mono transition-colors">
      <canvas
        ref={canvasRef}
        aria-label="Litematica schematic 3D viewer"
        className={cn(
          "block w-full outline-none",
          flyEnabled ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing",
        )}
        style={canvasStyle}
        onPointerDown={activate}
        onClick={onCanvasClick}
        onContextMenu={(event) => event.preventDefault()}
      />

      <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-3">
        <span className="border-tech-main/40 bg-surface-overlay/70 text-tech-main shrink-0 border px-2 py-0.5 text-xs font-bold tracking-wider shadow-sm backdrop-blur-sm">
          [LITEMATICA]
        </span>
        {box ? (
          <span className="text-tech-main/80 hidden text-[10px] tracking-widest uppercase md:inline-block">
            {box.maxX - box.minX + 1}×{layerCount}×{box.maxZ - box.minZ + 1}
          </span>
        ) : null}
      </div>

      <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2">
        <div className="border-tech-main/40 bg-surface-overlay/80 flex items-center border backdrop-blur-md">
          <IconButton label={t("resetView")} onClick={resetView} disabled={!box}>
            <Focus aria-hidden />
          </IconButton>
          {layerCount > 1 ? (
            <IconButton
              label={t("layerFilter")}
              aria-expanded={panelOpen}
              aria-pressed={filter !== null}
              onClick={() => setPanelOpen(!panelOpen)}
              disabled={flyEnabled}
              className="relative">
              <Layers aria-hidden />
              {filter ? (
                <span className="bg-tech-main absolute top-1 right-1 size-1.5 rounded-full" />
              ) : null}
            </IconButton>
          ) : null}
          <IconButton
            label={flyEnabled ? t("exitFly") : t("enterFly")}
            aria-pressed={flyEnabled}
            onClick={toggleFly}
            disabled={!box}>
            {flyEnabled ? <LogOut aria-hidden /> : <ScanEye aria-hidden />}
          </IconButton>
        </div>
        {panelOpen && box && !flyEnabled ? (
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
        ) : null}
      </div>

      {load.status !== "ready" ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="border-tech-main/40 bg-surface-overlay/90 text-tech-main border px-3 py-1.5 text-xs font-bold tracking-wider shadow-sm backdrop-blur-md">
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

      <ControlsHint active={active} flyEnabled={flyEnabled} locked={locked} />
    </div>
  )
}

interface LayerPanelProps {
  box: BlockBox
  draftY: number
  filter: LayerFilter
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
      <div className="border-tech-main/40 mb-3 flex border">
        <IconButton
          label={t("singleLayer")}
          aria-pressed={mode === "single"}
          onClick={() => onModeChange("single")}
          className="flex-1">
          <Square aria-hidden />
        </IconButton>
        <IconButton
          label={t("layersBelow")}
          aria-pressed={mode === "below"}
          onClick={() => onModeChange("below")}
          className="flex-1">
          <Layers2 aria-hidden />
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
  locked,
}: {
  active: boolean
  flyEnabled: boolean
  locked: boolean
}) {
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

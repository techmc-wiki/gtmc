"use client"

import type { PlayMode, SimPublication } from "@gtmc/microtiming/ponder"
import type { Pos, Sha } from "@gtmc/microtiming/wire"
import { IDENTITY_VIEW } from "@gtmc/ponder"
import { PanelRightOpen } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from "@/components/ui/shadcn/resizable"
import { cn } from "@/lib/cn"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import type { NodeAction } from "@/lib/ponder/sim/graph"
import { type GraphView, graphViewOf } from "@/lib/ponder/sim/graph-view"
import type { Hint, HintKind } from "@/lib/ponder/sim/hints"
import { type ActiveRun, liveRun } from "@/lib/ponder/sim/playback"
import type { SimSceneSource } from "@/lib/ponder/sim/source"
import { useTheme } from "@/lib/theme"

import PonderViewer from "./ponder-viewer"
import { SimActionHints } from "./sim-action-hints"
import { SimEventHints } from "./sim-event-hints"
import { SimLogPanel, TraceControls } from "./sim-log-panel"
import { PlayerPanel } from "./sim-panel"
import { SimParticleOverlay } from "./sim-particle-overlay"
import { SimQueuePanel } from "./sim-queue"
import { RouteBar } from "./sim-route"
import { SimTickBanner } from "./sim-tick-banner"
import { TransportBar } from "./sim-transport"
import { SimViewControls } from "./sim-view-controls"
import { useSimSession } from "./use-sim-session"

export interface SimPonderViewerProps {
  /** Publication base URL, for example `/sim/<sha256>`. */
  root: string
  /** SHA-256 of the publication's manifest object, printed by the microtiming CLI. */
  manifest: Sha
}

const NO_SUBSCRIBE = () => () => {}
const FULLSCREEN_SUPPORTED = (): boolean =>
  typeof document !== "undefined" && document.fullscreenEnabled
const FULLSCREEN_SERVER = () => false
const ZERO_MIN: Pos = [0, 0, 0]
/** Floor grid colours (sRGB), matching the static litematica viewer. */
const GRID_LIGHT = [0x94 / 255, 0xa3 / 255, 0xb8 / 255] as const
const GRID_DARK = [0x47 / 255, 0x55 / 255, 0x69 / 255] as const

/** Element fullscreen is a client capability; the server snapshot below is the fallback. */
function useFullscreen(
  element: HTMLElement | null,
): { active: boolean; toggle: () => void } | null {
  const supported = useSyncExternalStore(NO_SUBSCRIBE, FULLSCREEN_SUPPORTED, FULLSCREEN_SERVER)
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!element) return
    const onChange = () => setActive(document.fullscreenElement === element)
    document.addEventListener("fullscreenchange", onChange)
    return () => {
      document.removeEventListener("fullscreenchange", onChange)
      if (document.fullscreenElement === element) void document.exitFullscreen()
    }
  }, [element])
  const toggle = useCallback(() => {
    if (!element) return
    if (document.fullscreenElement === element) void document.exitFullscreen()
    else void element.requestFullscreen()
  }, [element])
  return useMemo(() => (supported ? { active, toggle } : null), [supported, active, toggle])
}

/** Overlay position: the scene tick in tick mode, the write count the step reached in event mode. */
function particlePosition(
  activeRun: ActiveRun | null,
  mode: PlayMode,
  tickIndex: number,
  stepIndex: number,
): number {
  if (!activeRun) return -1
  return mode === "tick" ? tickIndex : (activeRun.steps[stepIndex]?.writes ?? 0)
}

interface StageViewProps {
  source: SimSceneSource | null
  canRender: boolean
  /** Fill the stage's height, for fullscreen. */
  fill: boolean
  handlePlayer: (next: PonderPlayer | null) => void
  handleCanvas: (canvas: HTMLCanvasElement | null) => void
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
  activeRun: ActiveRun | null
  mode: PlayMode
  tickIndex: number
  stepIndex: number
  hints: readonly Hint[] | null
  hintFrom: number
  hintLabels: Record<HintKind, string>
  /** Event mode only: the current tick, announced over the canvas when it changes. */
  tickBanner: { tick: number; text: string } | null
  /** Clickable actions while a node waits for input. */
  actionHint: readonly NodeAction[] | null
  onAction: (action: NodeAction) => void
  publication: SimPublication | null
}

function StageView(props: StageViewProps) {
  const {
    source,
    canRender,
    fill,
    handlePlayer,
    handleCanvas,
    canvas,
    player,
    activeRun,
    mode,
    tickIndex,
    stepIndex,
    hints,
    hintFrom,
    hintLabels,
    tickBanner,
    actionHint,
    onAction,
    publication,
  } = props
  // Every overlay needs a built scene on a live GPU; without one the stage stays empty.
  if (!source || !canRender) return null
  const scene = player?.getScene() ?? null
  const view = player?.getSnapshot().view ?? IDENTITY_VIEW
  const boundsMin = publication?.manifest.bounds.min ?? ZERO_MIN

  return (
    <>
      <PonderViewer
        source={source}
        onPlayer={handlePlayer}
        onCanvas={handleCanvas}
        externalNavigation
        externalTimeline
        fill={fill}
      />
      <SimParticleOverlay
        canvas={canvas}
        scene={scene}
        view={view}
        core={activeRun?.core ?? null}
        mode={mode}
        position={particlePosition(activeRun, mode, tickIndex, stepIndex)}
        boundsMin={boundsMin}
      />
      {mode === "event" ? (
        <SimEventHints
          canvas={canvas}
          scene={scene}
          view={view}
          hints={hints}
          mode={mode}
          from={hintFrom}
          position={activeRun === null ? -1 : stepIndex}
          labels={hintLabels}
          boundsMin={boundsMin}
        />
      ) : null}
      {tickBanner ? (
        <SimTickBanner canvas={canvas} tick={tickBanner.tick} text={tickBanner.text} />
      ) : null}
      {canvas && scene && actionHint ? (
        <SimActionHints
          canvas={canvas}
          scene={scene}
          view={view}
          actions={actionHint}
          boundsMin={boundsMin}
          onAction={onAction}
        />
      ) : null}
    </>
  )
}

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

function GpuNotice({
  gpuAvailable,
  deviceLost,
  label,
}: {
  gpuAvailable: boolean | null
  deviceLost: boolean
  label: Translate
}) {
  if (!(gpuAvailable === false || deviceLost)) return null
  return (
    <p className="text-tech-main/70 mt-2 text-xs">
      {deviceLost
        ? label("notice.deviceLost", "The GPU device was lost; showing the run log instead.")
        : label("notice.noWebGpu", "WebGPU is unavailable; showing the run log instead.")}
    </p>
  )
}

/** Class names of the player chrome; the accordion panels add their own borders. */
function chromeOf(filled: boolean) {
  return {
    shell: cn("@container w-full", filled ? "bg-tech-bg flex h-full flex-col" : "my-8"),
    card: cn(
      "border-tech-line bg-surface-overlay flex w-full flex-col border",
      filled && "min-h-0 flex-1 overflow-hidden",
    ),
    stage: cn("@container min-w-0", filled && "flex h-full min-h-0 flex-col"),
    overlay: cn("relative", filled && "min-h-0 flex-1"),
  }
}

/** The collapsed trace sidebar in fullscreen: a rail that restores the column. */
function TraceRail({
  title,
  expand,
  onOpen,
}: {
  title: string
  expand: string
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      aria-label={expand}
      onClick={onOpen}
      className="border-tech-line text-tech-main/65 hover:text-tech-signal focus-visible:text-tech-signal flex h-full w-full flex-col items-center gap-2 border-l py-2 font-mono text-xs tracking-[0.06em] uppercase outline-none">
      <PanelRightOpen aria-hidden className="size-4" />
      <span className="[writing-mode:vertical-rl]">{title}</span>
    </button>
  )
}

/** The tick announced over the stage in event mode; silent while nothing plays. */
function tickBannerOf(mode: PlayMode, live: ActiveRun | null, stepIndex: number, text: string) {
  if (mode !== "event" || !live) return null
  return { tick: live.steps[stepIndex]?.tick ?? 0, text }
}

function SimulationSession({ root, manifest }: SimPonderViewerProps) {
  const s = useSimSession(root, manifest)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const [shell, setShell] = useState<HTMLDivElement | null>(null)
  const fullscreen = useFullscreen(shell)
  const filled = fullscreen?.active === true
  // The fullscreen trace is a real sidebar: collapsing it hides the column to a rail.
  const [traceOpen, setTraceOpen] = useState(true)
  const tracePanelRef = usePanelRef()
  useEffect(() => {
    if (!filled) return
    if (traceOpen) tracePanelRef.current?.expand()
    else tracePanelRef.current?.collapse()
  }, [filled, traceOpen, tracePanelRef])
  const live = liveRun(s.playback)
  const { resolvedTheme } = useTheme()
  const player = s.player
  useEffect(() => {
    if (!player) return
    player.renderer.setGrid(resolvedTheme === "dark" ? GRID_DARK : GRID_LIGHT)
    player.invalidate()
  }, [player, resolvedTheme])
  const playing = s.snapshot?.playing === true
  const tickBanner = tickBannerOf(s.mode, live, s.stepIndex, s.cursor.tickLabel)
  const chrome = chromeOf(filled)
  const graph = useMemo<GraphView>(
    () =>
      s.publication
        ? graphViewOf(s.publication.manifest, s.playback.nodeId, s.label)
        : { source: "", nodeIds: new Map<string, Sha>() },
    [s.publication, s.playback.nodeId, s.label],
  )
  const stage = (
    <div className={chrome.stage}>
      <div ref={wrapperRef} className={chrome.overlay}>
        <StageView
          source={s.source}
          canRender={s.canRender}
          fill={filled}
          handlePlayer={s.handlePlayer}
          handleCanvas={s.handleCanvas}
          canvas={s.canvas}
          player={s.player}
          activeRun={live}
          mode={s.mode}
          tickIndex={s.tickIndex}
          stepIndex={s.stepIndex}
          hints={s.hints}
          hintFrom={s.hintFrom}
          hintLabels={s.hintLabels}
          tickBanner={tickBanner}
          actionHint={s.actionHint}
          onAction={s.beginAction}
          publication={s.publication}
        />
        <SimViewControls
          containerRef={wrapperRef}
          canvas={s.canvas}
          player={s.player}
          fullscreen={filled}
        />
      </div>
    </div>
  )

  const trace = (
    <SimLogPanel
      run={s.logRun}
      filter={s.filter}
      onHover={s.onHover}
      onSelectLine={(line) => {
        if (s.mode === "tick") s.seekTick(line.line.tick)
        else if (line.step !== null) s.seekStep(line.step)
      }}
      lang={s.lang}
      className={filled ? "h-full min-h-0" : undefined}
    />
  )

  const scenePanel = (
    <PlayerPanel
      title={s.label("panels.scene", "Scene")}
      defaultOpen
      className={cn(
        filled && "flex min-h-0 flex-col data-[open=true]:min-h-64 data-[open=true]:flex-1",
      )}>
      {stage}
    </PlayerPanel>
  )

  const routePanel = (
    <PlayerPanel title={s.label("panels.route", "Route")} className="border-tech-line border-t">
      <RouteBar
        graph={graph.source}
        nodeIds={graph.nodeIds}
        onSelectNode={s.jumpTo}
        phase={s.phase}
        playing={playing}
        policy={s.policy}
        label={s.label}
        onAction={s.beginAction}
        onRandomTick={s.randomTick}
        onRestart={s.restart}
      />
    </PlayerPanel>
  )

  const queuePanel = (
    <PlayerPanel
      title={s.label("panels.queue", "Queues")}
      defaultOpen={filled}
      className={cn("border-tech-line", filled ? "shrink-0 border-b" : "border-t")}>
      <SimQueuePanel
        queue={s.queue}
        manifest={s.publication?.manifest ?? null}
        onHover={s.onHover}
        onSelectStep={(index) => {
          const step = live?.steps[index]
          if (s.mode === "tick" && step) s.seekTick(step.tick)
          else s.seekStep(index)
        }}
        label={s.label}
      />
    </PlayerPanel>
  )

  // Fullscreen is a workspace: the trace keeps its own column on the right and opens
  // there; the inline player is a single column, so the trace sits below instead.
  const traceTitle = s.label("panels.trace", "Trace")
  const tracePanel = (
    <PlayerPanel
      title={traceTitle}
      defaultOpen={filled}
      open={filled ? traceOpen : undefined}
      onOpenChange={filled ? setTraceOpen : undefined}
      className={cn("border-tech-line", filled ? "flex min-h-0 flex-1 flex-col" : "border-t")}
      actions={
        <TraceControls
          filter={s.filter}
          onFilterChange={s.setFilter}
          onCopy={s.copyLog}
          portal={filled ? shell : null}
          label={s.label}
        />
      }>
      {trace}
    </PlayerPanel>
  )

  const transport = (
    <TransportBar
      snapshot={s.snapshot}
      canPlay={s.canPlay}
      label={s.label}
      playPause={s.playPause}
      reset={s.restart}
      player={s.player}
      mode={s.mode}
      switchMode={s.switchMode}
      activeRun={live}
      seekTick={s.seekTick}
      seekStep={s.seekStep}
      fullscreen={fullscreen}
      cursor={s.cursor}
    />
  )

  return (
    <div ref={setShell} className={chrome.shell}>
      <div className={chrome.card}>
        {filled ? (
          <ResizablePanelGroup orientation="horizontal" className="flex min-h-0 flex-1">
            <ResizablePanel minSize="22rem" className="min-w-0">
              <div className="flex h-full min-h-0 flex-col">
                {scenePanel}
                {transport}
                {routePanel}
              </div>
            </ResizablePanel>
            <ResizableHandle
              withHandle
              aria-label={s.label("controls.resizeTrace", "Resize the trace panel")}
            />
            <ResizablePanel
              panelRef={tracePanelRef}
              collapsible
              collapsedSize="2.5rem"
              defaultSize={352}
              minSize="14rem"
              maxSize="45%"
              groupResizeBehavior="preserve-pixel-size"
              onResize={(size) => setTraceOpen(size.inPixels > 60)}
              className="min-w-0">
              {traceOpen ? (
                <div className="flex h-full min-h-0 flex-col">
                  {queuePanel}
                  {tracePanel}
                </div>
              ) : (
                <TraceRail
                  title={traceTitle}
                  expand={s.label("controls.expand", "Expand {name}", { name: traceTitle })}
                  onOpen={() => setTraceOpen(true)}
                />
              )}
            </ResizablePanel>
          </ResizablePanelGroup>
        ) : (
          <div className="flex flex-col">
            {scenePanel}
            {transport}
            {routePanel}
            {queuePanel}
            {tracePanel}
          </div>
        )}
      </div>

      {s.problems.map((problem) => (
        <p
          key={problem}
          className="border-tech-line text-tech-main/70 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
          {problem}
        </p>
      ))}

      <GpuNotice gpuAvailable={s.gpuAvailable} deviceLost={s.deviceLost} label={s.label} />
    </div>
  )
}

export default function SimPonderViewer({ root, manifest }: SimPonderViewerProps) {
  // A different publication is a fresh session; remount so no stale run state leaks.
  return <SimulationSession key={`${root}/${manifest}`} root={root} manifest={manifest} />
}

"use client"

import type { PlayMode, SimPublication } from "@gtmc/microtiming/ponder"
import type { Pos, Sha } from "@gtmc/microtiming/wire"
import { IDENTITY_VIEW } from "@gtmc/ponder"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/shadcn/resizable"
import { cn } from "@/lib/cn"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import type { NodeAction } from "@/lib/ponder/sim/graph"
import { graphViewOf } from "@/lib/ponder/sim/graph-view"
import type { Hint, HintKind } from "@/lib/ponder/sim/hints"
import { type ActiveRun, liveRun } from "@/lib/ponder/sim/playback"
import type { SimSceneSource } from "@/lib/ponder/sim/source"

import PonderViewer from "./ponder-viewer"
import { SimActionHints } from "./sim-action-hints"
import { SimEventHints } from "./sim-event-hints"
import { SimLogPanel, type LogRunView } from "./sim-log-panel"
import { SimParticleOverlay } from "./sim-particle-overlay"
import { RouteBar } from "./sim-route"
import { SimStackPanel } from "./sim-stack-panel"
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
/** Below this the trace cannot sit beside the stage; it stacks underneath instead. */
const WIDE_PLAYER = 672
const TRACE_WIDTH = 288
const TRACE_WIDTH_FULLSCREEN = 352

/** Whether the player is wide enough to split the stage and the trace side by side. */
function useWideContainer(element: HTMLElement | null): boolean {
  const [wide, setWide] = useState(true)
  // Before paint, so a narrow player never flashes a horizontal split.
  useLayoutEffect(() => {
    if (!element) return
    const measure = () => setWide(element.clientWidth >= WIDE_PLAYER)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return wide
}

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
      {player && publication && actionHint ? (
        <SimActionHints
          player={player}
          time={player.getSnapshot().time}
          actions={actionHint}
          boundsMin={boundsMin}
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

/** Class names of the player chrome; the split and the stacked box differ only in layout. */
function chromeOf(filled: boolean) {
  return {
    shell: cn("@container w-full", filled ? "bg-tech-bg flex h-full flex-col" : "my-8"),
    split: cn(
      "border-tech-line bg-surface-overlay w-full items-stretch border",
      filled ? "min-h-0 flex-1" : "h-auto",
    ),
    stack: cn(
      "border-tech-line bg-surface-overlay grid w-full border",
      filled && "min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto]",
    ),
    stage: cn("@container min-w-0", filled && "flex h-full min-h-0 flex-col"),
    overlay: cn("relative", filled && "min-h-0 flex-1"),
    trace: cn("border-tech-line h-full min-w-0"),
  }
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
  const wide = useWideContainer(shell)
  const live = liveRun(s.playback)
  const playing = s.snapshot?.playing === true
  const tickBanner = tickBannerOf(s.mode, live, s.stepIndex, s.cursor.tickLabel)
  const chrome = chromeOf(filled)
  const graph = useMemo(
    () => (s.publication ? graphViewOf(s.publication.manifest, s.playback.nodeId, s.label) : ""),
    [s.publication, s.playback.nodeId, s.label],
  )
  /** The log reads the focused run; the live one until the reader picks a pinned step. */
  const logRun = useMemo<LogRunView | null>(() => {
    const focused = s.steps.find((step) => step.id === s.focusedStepId)
    if (focused) {
      return {
        run: focused.run,
        stepIndex: (focused.run?.steps.length ?? 0) - 1,
        selectable: false,
        following: false,
        status: focused.status,
        error: focused.error,
      }
    }
    if (s.live) {
      return {
        run: s.live.run,
        stepIndex: s.live.stepIndex,
        selectable: true,
        following: true,
        status: "ready",
        error: null,
      }
    }
    const last = s.steps.at(-1)
    return last
      ? {
          run: last.run,
          stepIndex: (last.run?.steps.length ?? 0) - 1,
          selectable: false,
          following: false,
          status: last.status,
          error: last.error,
        }
      : null
  }, [s.focusedStepId, s.live, s.steps])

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
          publication={s.publication}
        />
        <SimViewControls
          containerRef={wrapperRef}
          canvas={s.canvas}
          player={s.player}
          fullscreen={filled}
        />
      </div>

      <RouteBar
        graph={graph}
        stack={
          <SimStackPanel
            live={s.live}
            steps={s.steps}
            history={s.history}
            focusedStepId={s.focusedStepId}
            onFocusStep={s.focusStep}
            onToggleStep={s.toggleStep}
            portal={filled ? shell : null}
          />
        }
        phase={s.phase}
        playing={playing}
        policy={s.policy}
        label={s.label}
        onAction={s.beginAction}
        onRandomTick={s.randomTick}
        onRestart={s.restart}
        stepCounts={s.stepCounts}
        focusedAction={s.focusedAction}
      />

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
    </div>
  )

  const trace = (
    <aside className={cn(chrome.trace, !wide && "border-t")}>
      <SimLogPanel
        run={logRun}
        filter={s.filter}
        onFilterChange={s.setFilter}
        onHover={s.onHover}
        onCopy={s.copyLog}
        onSelectLine={(line) => {
          if (s.mode === "tick") s.seekTick(line.line.tick)
          else if (line.step !== null) s.seekStep(line.step)
        }}
        portal={filled ? shell : null}
        lang={s.lang}
      />
    </aside>
  )

  return (
    <div ref={setShell} className={chrome.shell}>
      {wide ? (
        <ResizablePanelGroup orientation="horizontal" className={chrome.split}>
          <ResizablePanel minSize="22rem" className="min-w-0">
            {stage}
          </ResizablePanel>
          <ResizableHandle
            withHandle
            aria-label={s.label("controls.resizeTrace", "Resize the trace panel")}
          />
          <ResizablePanel
            defaultSize={filled ? TRACE_WIDTH_FULLSCREEN : TRACE_WIDTH}
            minSize="14rem"
            maxSize="45%"
            groupResizeBehavior="preserve-pixel-size"
            className="min-w-0">
            {trace}
          </ResizablePanel>
        </ResizablePanelGroup>
      ) : (
        <div className={chrome.stack}>
          {stage}
          {trace}
        </div>
      )}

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

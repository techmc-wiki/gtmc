"use client"

import type { SimPublication } from "@gtmc/microtiming/ponder"
import type { Pos, Sha } from "@gtmc/microtiming/wire"
import { IDENTITY_VIEW } from "@gtmc/ponder"
import { ArrowUpRight, ChevronLeft, ChevronRight, Maximize2, PanelRightOpen } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { IconButton } from "@/components/ui/icon-button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from "@/components/ui/shadcn/resizable"
import { Link } from "@/i18n/navigation"
import { cn } from "@/lib/cn"
import type { NodeAction } from "@/lib/microtiming/graph"
import { type GraphView, graphViewOf } from "@/lib/microtiming/graph-view"
import type { Hint, HintLabels } from "@/lib/microtiming/hints"
import { type ActiveRun, liveRun } from "@/lib/microtiming/playback"
import type { MicrotimingSceneSource } from "@/lib/microtiming/source"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import { useTheme } from "@/lib/theme"

import { MicrotimingActionHints, useLeavingActions } from "./microtiming-action-hints"
import { MicrotimingEventHints } from "./microtiming-event-hints"
import { MicrotimingLogPanel, TraceControls } from "./microtiming-log-panel"
import { PlayerPanel } from "./microtiming-panel"
import { MicrotimingParticleOverlay } from "./microtiming-particle-overlay"
import { MicrotimingQueuePanel } from "./microtiming-queue"
import { RouteBar } from "./microtiming-route"
import { MicrotimingTickBanner } from "./microtiming-tick-banner"
import { ModeSwitch, RunTimeline, SpeedSwitch, TransportBar } from "./microtiming-transport"
import { MicrotimingViewControls } from "./microtiming-view-controls"
import PonderViewer from "./ponder-viewer"
import { useMicrotimingSession } from "./use-microtiming-session"

export interface MicrotimingPonderViewerProps {
  /** Publication base URL, for example `/microtiming-assets/<sha256>`. */
  root: string
  /** SHA-256 of the publication's manifest object, printed by the microtiming CLI. */
  manifest: Sha
  /** Stands the workspace up as a page: the fullscreen layout without the browser's Fullscreen API. */
  expanded?: boolean
  /** Locale-less route of the standalone page; renders the "open full page" action. */
  standaloneHref?: string
}

/** The fullscreen toggle's chip, shared with the standalone-page link beside it. */
const SHELL_ACTION_CLASS =
  "border-tech-line text-tech-main/75 hover:text-tech-signal focus-visible:text-tech-signal flex items-center gap-1.5 border px-2.5 py-1 font-mono text-xs tracking-[0.06em] uppercase transition-colors outline-none"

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

/** Overlay position: the write count the shown step reached. */
function particlePosition(activeRun: ActiveRun | null, stepIndex: number): number {
  if (!activeRun) return -1
  return activeRun.steps[stepIndex]?.writes ?? 0
}

interface StageViewProps {
  source: MicrotimingSceneSource | null
  canRender: boolean
  /** Fill the stage's height, for fullscreen. */
  fill: boolean
  handlePlayer: (next: PonderPlayer | null) => void
  handleCanvas: (canvas: HTMLCanvasElement | null) => void
  canvas: HTMLCanvasElement | null
  player: PonderPlayer | null
  activeRun: ActiveRun | null
  stepIndex: number
  hints: readonly Hint[] | null
  hintFrom: number
  hintLabels: HintLabels
  /** The current tick, announced over the canvas when it changes. */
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
    stepIndex,
    hints,
    hintFrom,
    hintLabels,
    tickBanner,
    actionHint,
    onAction,
    publication,
  } = props
  const shownActions = useLeavingActions(actionHint)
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
        autoPlay={false}
        fill={fill}
      />
      <MicrotimingParticleOverlay
        canvas={canvas}
        scene={scene}
        view={view}
        core={activeRun?.core ?? null}
        position={particlePosition(activeRun, stepIndex)}
        boundsMin={boundsMin}
      />
      <MicrotimingEventHints
        canvas={canvas}
        scene={scene}
        view={view}
        hints={hints}
        from={hintFrom}
        position={activeRun === null ? -1 : stepIndex}
        labels={hintLabels}
        boundsMin={boundsMin}
      />
      {tickBanner ? (
        <MicrotimingTickBanner canvas={canvas} tick={tickBanner.tick} text={tickBanner.text} />
      ) : null}
      {canvas && scene && shownActions.actions ? (
        <MicrotimingActionHints
          canvas={canvas}
          scene={scene}
          view={view}
          actions={shownActions.actions}
          boundsMin={boundsMin}
          onAction={onAction}
          leaving={shownActions.leaving}
        />
      ) : null}
    </>
  )
}

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

function GpuNotice({
  gpuAvailable,
  deviceLost,
  filled,
  label,
}: {
  gpuAvailable: boolean | null
  deviceLost: boolean
  /** Fullscreen carries the run log; the inline scene has nowhere to put it. */
  filled: boolean
  label: Translate
}) {
  if (!(gpuAvailable === false || deviceLost)) return null
  const message = deviceLost
    ? filled
      ? label("notice.deviceLost", "The GPU device was lost; showing the run log instead.")
      : label(
          "notice.deviceLostInline",
          "The GPU device was lost; enter fullscreen to read the run log.",
        )
    : filled
      ? label("notice.noWebGpu", "WebGPU is unavailable; showing the run log instead.")
      : label(
          "notice.noWebGpuInline",
          "WebGPU is unavailable; enter fullscreen to read the run log.",
        )
  return <p className="text-tech-main/70 mt-2 text-xs">{message}</p>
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

/** The tick announced over the stage; silent while nothing plays. */
function tickBannerOf(live: ActiveRun | null, stepIndex: number, text: string) {
  if (!live) return null
  return { tick: live.steps[stepIndex]?.tick ?? 0, text }
}

function SimulationSession({
  root,
  manifest,
  expanded,
  standaloneHref,
}: MicrotimingPonderViewerProps) {
  const s = useMicrotimingSession(root, manifest)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const [shell, setShell] = useState<HTMLDivElement | null>(null)
  const fullscreen = useFullscreen(shell)
  const filled = fullscreen?.active === true || expanded === true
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
  const tickBanner = tickBannerOf(live, s.stepIndex, s.cursor.tickLabel)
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
          stepIndex={s.stepIndex}
          hints={s.hints}
          hintFrom={s.hintFrom}
          hintLabels={s.hintLabels}
          tickBanner={tickBanner}
          actionHint={s.actionHint}
          onAction={s.beginAction}
          publication={s.publication}
        />
        <MicrotimingViewControls
          containerRef={wrapperRef}
          canvas={s.canvas}
          player={s.player}
          fullscreen={filled}
        />
      </div>
    </div>
  )

  const trace = (
    <MicrotimingLogPanel
      run={s.logRun}
      filter={s.filter}
      onHover={s.onHover}
      onSelectLine={(line) => {
        if (line.step !== null) s.seekStep(line.step)
      }}
      lang={s.lang}
      className="h-full min-h-0"
    />
  )

  const scenePanel = (
    <PlayerPanel
      title={s.label("panels.scene", "Scene")}
      defaultOpen
      className="flex min-h-0 flex-col data-[open=true]:min-h-64 data-[open=true]:flex-1">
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
      defaultOpen
      className="border-tech-line shrink-0 border-b">
      <MicrotimingQueuePanel
        queue={s.queue}
        manifest={s.publication?.manifest ?? null}
        onHover={s.onHover}
        onSelectStep={s.seekStep}
        label={s.label}
      />
    </PlayerPanel>
  )

  // Fullscreen is the workspace: the trace keeps its own column on the right.
  const traceTitle = s.label("panels.trace", "Trace")
  const tracePanel = (
    <PlayerPanel
      title={traceTitle}
      defaultOpen
      open={traceOpen}
      onOpenChange={setTraceOpen}
      className="border-tech-line flex min-h-0 flex-1 flex-col"
      actions={
        <TraceControls
          filter={s.filter}
          onFilterChange={s.setFilter}
          onCopy={s.copyLog}
          portal={shell}
          label={s.label}
        />
      }>
      {trace}
    </PlayerPanel>
  )

  const transport = (
    <TransportBar
      label={s.label}
      mode={s.mode}
      switchMode={s.switchMode}
      speed={s.speed}
      setSpeed={s.setSpeed}
      portal={shell}
      snapshot={s.snapshot}
      canPlay={s.canPlay}
      playPause={s.playPause}
      reset={s.restart}
      player={s.player}
      hasRun={live !== null}
      fullscreen={fullscreen}
      cursor={s.cursor}
    />
  )
  // Inline has no play button, so seeking and stepping keep a playing run playing.
  const keepPlaying =
    <A extends unknown[]>(move: (...args: A) => void) =>
    (...args: A) => {
      const resume = playing
      move(...args)
      if (resume) s.player?.play()
    }
  const inlineCursor = { ...s.cursor, seek: keepPlaying(s.cursor.seek) }
  const inlinePrevious = s.cursor.previous
  const inlineNext = s.cursor.next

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
          <>
            {stage}
            <div className="border-tech-line flex flex-wrap items-center gap-2 border-t px-2 py-2">
              <ModeSwitch mode={s.mode} switchMode={s.switchMode} label={s.label} />
              <div className="flex min-w-40 flex-1 items-center gap-1">
                <IconButton
                  className="size-7"
                  label={s.cursor.previousLabel}
                  onClick={inlinePrevious ? keepPlaying(inlinePrevious) : undefined}
                  disabled={inlinePrevious === null}>
                  <ChevronLeft aria-hidden />
                </IconButton>
                <IconButton
                  className="size-7"
                  label={s.cursor.nextLabel}
                  onClick={inlineNext ? keepPlaying(inlineNext) : undefined}
                  disabled={inlineNext === null}>
                  <ChevronRight aria-hidden />
                </IconButton>
                <RunTimeline hasRun={live !== null} cursor={inlineCursor} label={s.label} />
              </div>
              <SpeedSwitch speed={s.speed} setSpeed={s.setSpeed} portal={shell} label={s.label} />
              {standaloneHref ? (
                <Link href={standaloneHref} className={SHELL_ACTION_CLASS}>
                  <ArrowUpRight aria-hidden className="size-3.5" />
                  {s.label("controls.openPage", "Detail")}
                </Link>
              ) : null}
              {fullscreen ? (
                <button type="button" onClick={fullscreen.toggle} className={SHELL_ACTION_CLASS}>
                  <Maximize2 aria-hidden className="size-3.5" />
                  {s.label("controls.fullscreen", "Fullscreen")}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      {s.problems.map((problem) => (
        <p
          key={problem}
          className="border-tech-line text-tech-main/70 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
          {problem}
        </p>
      ))}

      <GpuNotice
        gpuAvailable={s.gpuAvailable}
        deviceLost={s.deviceLost}
        filled={filled}
        label={s.label}
      />
    </div>
  )
}

export default function MicrotimingPonderViewer(props: MicrotimingPonderViewerProps) {
  // A different publication is a fresh session; remount so no stale run state leaks.
  return <SimulationSession key={`${props.root}/${props.manifest}`} {...props} />
}

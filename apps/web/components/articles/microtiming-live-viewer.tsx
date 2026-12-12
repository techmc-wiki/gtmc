"use client"

import { eventFrames, LEAD_TICKS } from "@gtmc/microtiming/ponder"
import {
  buildQueueTimeline,
  type DoorHalf,
  LIVE_CHECKPOINT_EVERY,
  LIVE_MAX_CHECKPOINTS,
  type LiveManifest,
  type Pos,
} from "@gtmc/microtiming/wire"
import { BlockPos, IDENTITY_VIEW, Selection } from "@gtmc/ponder"
import { useLocale, useTranslations } from "next-intl"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { Button } from "@/components/ui/shadcn/button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  usePanelRef,
} from "@/components/ui/shadcn/resizable"
import { Link } from "@/i18n/navigation"
import { cn } from "@/lib/cn"
import { buildHints, type HintLabels, hintVisible } from "@/lib/microtiming/hints"
import { copyAsText, DEFAULT_LOG_FILTER, visibleStepIndices } from "@/lib/microtiming/log"
import { attachActionPicking, type PickableAction } from "@/lib/microtiming/pick"
import { STAGE_OF_PHASE } from "@/lib/microtiming/stages"

import { MicrotimingActionHints, useLeavingActions } from "./microtiming-action-hints"
import { MicrotimingEventHints } from "./microtiming-event-hints"
import { MicrotimingLogPanel, TraceControls } from "./microtiming-log-panel"
import { PlayerPanel } from "./microtiming-panel"
import { MicrotimingParticleOverlay } from "./microtiming-particle-overlay"
import { chromeOf, type MicrotimingPonderViewerProps, TraceRail } from "./microtiming-ponder-viewer"
import { MicrotimingQueuePanel } from "./microtiming-queue"
import { TransportBar } from "./microtiming-transport"
import { MicrotimingViewControls } from "./microtiming-view-controls"
import PonderViewer from "./ponder-viewer"
import { useMicrotimingLive } from "./use-microtiming-live"

const NO_SUBSCRIBE = () => () => {}
const NO_SNAPSHOT = () => null
const TIMELINE_TICKS = (LIVE_MAX_CHECKPOINTS - 1) * LIVE_CHECKPOINT_EVERY

type Props = Omit<MicrotimingPonderViewerProps, "manifest"> & { manifest: LiveManifest }

export default function MicrotimingLiveViewer({ root, manifest, expanded, standaloneHref }: Props) {
  const t = useTranslations("ponderPlayback")
  const locale = useLocale()
  const lang = locale === "zh" ? "zh" : "en"
  const s = useMicrotimingLive(root, manifest)
  const { player, canvas, ready, event, stage, click, finishEvent, particles } = s
  const container = useRef<HTMLDivElement>(null)
  const snapshot = useSyncExternalStore(
    player?.subscribe ?? NO_SUBSCRIBE,
    player?.getSnapshot ?? NO_SNAPSHOT,
    NO_SNAPSHOT,
  )
  const [filter, setFilter] = useState(DEFAULT_LOG_FILTER)
  const [pin, setPin] = useState<{ event: typeof event; step: number; time: number } | null>(null)
  const eventBoard = useRef<typeof event>(null)
  const [shell, setShell] = useState<HTMLDivElement | null>(null)
  const [traceOpen, setTraceOpen] = useState(true)
  const [actionHintsHidden, setActionHintsHidden] = useState(false)
  const tracePanelRef = usePanelRef()
  useEffect(() => {
    if (!expanded) return
    if (traceOpen) tracePanelRef.current?.expand()
    else tracePanelRef.current?.collapse()
  }, [expanded, traceOpen, tracePanelRef])
  const boundsMin = manifest.bounds.min
  const scene = player?.getScene() ?? null
  const view = snapshot?.view ?? IDENTITY_VIEW
  const actions = useMemo(
    () => ready?.actions.map(({ id, at, type, half }) => ({ action: id, at, type, half })) ?? [],
    [ready],
  )
  const canClick = s.status.kind === "running" && s.target === null
  const onAction = useCallback(
    (action: PickableAction, half?: DoorHalf) => click(action.action, half ?? action.half),
    [click],
  )
  useEffect(() => {
    if (canClick && canvas && player) {
      return attachActionPicking(canvas, player, actions, boundsMin, onAction)
    }
  }, [actions, boundsMin, canClick, canvas, onAction, player])
  const offered = canClick && actions.length > 0
  const shownActions = useLeavingActions(offered && !actionHintsHidden ? actions : null)
  const track = useMemo(() => {
    if (!event) return null
    const { steps, view: trace } = event.projection
    const paced = visibleStepIndices(trace, steps, filter, lang)
    const visible: number[] = []
    // Absolute ticks identify the displayed log rows; pacing only needs the tick within this scene.
    const localSteps = steps.map((step, index) => {
      if (paced.has(index)) visible.push(index)
      return { ...step, tick: step.tick - event.projection.tick + 1 }
    })
    return {
      paced,
      visible,
      localSteps,
      frames: eventFrames(localSteps, paced),
      hints: buildHints(trace, steps).filter((hint) => hintVisible(hint, filter)),
      queue: buildQueueTimeline(event.queueSeed, steps, trace),
    }
  }, [event, filter, lang])
  useEffect(() => {
    if (!event || !track || !player || !stage.current) return
    const { landing } = event
    const sameEvent = eventBoard.current === event
    const landingIndex =
      sameEvent || !landing
        ? undefined
        : landing === "end"
          ? track.visible.at(-1)
          : track.visible[0]
    const time = sameEvent
      ? player.getSnapshot().time
      : landingIndex === undefined
        ? LEAD_TICKS
        : track.frames[landingIndex]!
    stage.current.showEvent(
      event.cells,
      event.projection.core,
      track.localSteps,
      track.paced,
      locale,
    )
    if (time > LEAD_TICKS) player.seek(time)
    if (landingIndex !== undefined) setPin({ event, step: landingIndex, time })
    eventBoard.current = event
  }, [event, locale, player, stage, track])
  useEffect(() => {
    if (!event || !player || !track || !s.playing || snapshot?.status !== "ready") return
    const current = player.getSnapshot()
    if (current.finished) finishEvent(event.projection)
    else if (!current.playing) player.play()
  }, [event, finishEvent, player, s.playing, snapshot, track])
  const steps = event?.projection.steps
  const time = snapshot?.time ?? 0
  const stepIndex =
    track && steps
      ? pin && pin.event === event && pin.time === time
        ? pin.step
        : steps.findLastIndex((step, index) => step.effective && track.frames[index]! <= time)
      : -1
  const seekStep = (index: number) => {
    if (!player || !track || !event) return
    if (s.playing) s.togglePlaying()
    const target = track.frames[index]!
    player.seek(target)
    setPin({ event, step: index, time: target })
  }
  const onHover = (positions: readonly Pos[]) => {
    if (!scene || !player) return
    scene.outliner.showCluster(
      "input",
      "log-hover",
      new Selection(
        positions.map(
          ([x, y, z]) => new BlockPos(x - boundsMin[0], y - boundsMin[1], z - boundsMin[2]),
        ),
      ),
    )
    player.invalidate()
  }
  const label = (key: string, fallback: string, values?: Record<string, string | number>) =>
    t.has(key) ? (values ? t(key, values) : t(key)) : fallback
  const hintLabels = useMemo(
    (): HintLabels => ({
      tileTickAdd: t("hints.tileTickAdd"),
      tileTickRun: t("hints.tileTickRun"),
      blockEventAdd: t("hints.blockEventAdd"),
      blockEventRun: t("hints.blockEventRun"),
      ncTarget: t("hints.ncTarget"),
      ppTarget: t("hints.ppTarget"),
      write: t("hints.write"),
    }),
    [t],
  )
  const running = s.status.kind === "running"
  const eventMode = s.mode === "event"
  const cursor = s.target ?? s.tick
  // The worker runs up to two ticks ahead, so `newest` flickers around the shown tick; at the live
  // edge the timeline ends at the shown tick instead.
  const end = s.history || s.target !== null ? s.newest : cursor
  const start = Math.max(s.oldest, end - TIMELINE_TICKS)
  const visible = track?.visible
  const previousStep = visible?.findLast((index) => index < stepIndex)
  const nextStep = visible?.find((index) => index > stepIndex)
  const ordinal = visible?.findLastIndex((index) => index <= stepIndex) ?? -1
  const currentStep = steps?.[stepIndex]
  const stageName = currentStep ? STAGE_OF_PHASE[currentStep.phase] : null
  const previous =
    !running || (eventMode && s.target !== null)
      ? null
      : eventMode && previousStep !== undefined
        ? () => seekStep(previousStep)
        : cursor > s.oldest + (eventMode ? 1 : 0)
          ? () => s.seek(cursor - 1, eventMode ? "end" : undefined)
          : null
  const next =
    !running || (eventMode && s.target !== null)
      ? null
      : eventMode && nextStep !== undefined
        ? () => seekStep(nextStep)
        : cursor < s.newest
          ? () => s.seek(cursor + 1, eventMode ? "start" : undefined)
          : null
  const chrome = chromeOf(expanded === true)
  const queue = track
    ? {
        state: track.queue.at(stepIndex),
        tick: steps?.[stepIndex]?.tick ?? s.tick - 1,
        stepIndex,
        fromStep: 0,
        selectable: true,
      }
    : null
  const stageView = (
    <div ref={container} className={chrome.overlay}>
      {s.source ? (
        <PonderViewer
          source={s.source}
          onPlayer={s.handlePlayer}
          onCanvas={s.handleCanvas}
          externalNavigation
          externalTimeline
          fill={expanded}
          autoPlay={false}
        />
      ) : (
        <div className="aspect-[4/3] w-full" />
      )}
      <MicrotimingViewControls
        containerRef={container}
        player={player}
        canvas={canvas}
        fullscreen={expanded === true}
        actionHints={
          offered
            ? { hidden: actionHintsHidden, toggle: () => setActionHintsHidden((h) => !h) }
            : null
        }
      />
      <MicrotimingParticleOverlay
        canvas={canvas}
        scene={scene}
        view={view}
        core={null}
        position={-1}
        boundsMin={boundsMin}
        live={particles}
      />
      {track && eventMode ? (
        <MicrotimingEventHints
          canvas={canvas}
          scene={scene}
          view={view}
          hints={track.hints}
          from={stepIndex}
          position={stepIndex}
          labels={hintLabels}
          boundsMin={boundsMin}
        />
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
    </div>
  )
  const transport = (
    <TransportBar
      label={label}
      mode={s.mode}
      switchMode={(mode) => {
        if (mode !== s.mode) s.switchMode()
      }}
      speed={s.speed}
      setSpeed={s.setSpeed}
      portal={shell}
      playing={s.playing}
      canPlay={running && player !== null}
      playPause={s.togglePlaying}
      reset={s.reset}
      canReset={ready !== null && s.status.kind !== "opening"}
      hasRun={running && end > start}
      fullscreen={null}
      cursor={{
        tickLabel: t("stage.tick", { tick: cursor }),
        stage: eventMode && stageName !== null ? t(`stage.${stageName}`) : null,
        position:
          eventMode && visible?.length ? `${Math.max(ordinal, 0) + 1} / ${visible.length}` : "",
        ordinal: cursor - start,
        length: end - start,
        seek: (offset) => s.seek(start + offset),
        previous,
        next,
        previousLabel: t(eventMode ? "event.previous" : "live.previousTick"),
        nextLabel: t(eventMode ? "event.next" : "live.nextTick"),
      }}>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => s.seek(s.newest)}
        disabled={!running || (!s.history && s.target === null)}>
        {t("live.backToLatest")}
      </Button>
    </TransportBar>
  )
  // Caught up with a frozen world: nothing will happen until the reader clicks.
  const waiting = running && s.waiting && s.tick >= s.newest
  const status = (
    <div className="border-tech-line text-tech-main/70 flex flex-wrap items-center gap-2 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
      <span role={s.status.kind === "failed" ? "alert" : undefined}>
        {s.status.kind === "failed"
          ? t("live.failure", {
              tick: s.status.tick,
              code: s.status.code,
              message: s.status.message,
            })
          : t(
              s.status.kind === "opening"
                ? "live.opening"
                : waiting
                  ? "live.waiting"
                  : "live.running",
            )}
      </span>
      {running && !waiting && s.playing && !eventMode && s.tps !== null && s.tps < 20 * s.speed ? (
        <span>{t("live.tps", { tps: s.tps })}</span>
      ) : null}
      {standaloneHref ? (
        <Link href={standaloneHref} className="hover:text-tech-signal ml-auto underline">
          {t("controls.openPage")}
        </Link>
      ) : null}
    </div>
  )
  const traceTitle = t("panels.trace")
  const queuePanel = (
    <PlayerPanel
      title={t("panels.queue")}
      className={cn(
        "border-tech-line border-b",
        expanded && "flex max-h-1/2 min-h-0 shrink-0 flex-col",
      )}
      defaultOpen>
      <div className={cn(expanded && "h-full overflow-y-auto")}>
        <MicrotimingQueuePanel
          queue={queue}
          manifest={manifest}
          onHover={onHover}
          onSelectStep={seekStep}
          label={label}
        />
      </div>
    </PlayerPanel>
  )
  const noEvents = (
    <p className="text-tech-main/55 px-2 py-3 font-mono text-xs">
      {t(s.target === null ? "live.noEvents" : "loading")}
    </p>
  )
  const tracePanel = (
    <PlayerPanel
      title={traceTitle}
      defaultOpen
      open={expanded ? traceOpen : undefined}
      onOpenChange={expanded ? setTraceOpen : undefined}
      className={expanded ? "border-tech-line flex min-h-0 flex-1 flex-col" : undefined}
      actions={
        eventMode && event ? (
          <TraceControls
            filter={filter}
            onFilterChange={setFilter}
            onCopy={() => {
              void navigator.clipboard.writeText(copyAsText(event.projection.view, filter, lang))
            }}
            portal={shell}
            label={label}
          />
        ) : null
      }>
      {!eventMode ? (
        <p className="text-tech-main/55 px-2 py-3 font-mono text-xs">{t("live.eventModeHint")}</p>
      ) : event ? (
        <MicrotimingLogPanel
          run={{
            run: event.projection,
            stepIndex,
            selectable: true,
            following: s.playing,
            status: "ready",
            error: null,
          }}
          filter={filter}
          onSelectLine={(line) => {
            if (line.step !== null) seekStep(line.step)
          }}
          onHover={onHover}
          lang={lang}
          className={expanded ? "h-full min-h-0" : undefined}
        />
      ) : (
        noEvents
      )}
    </PlayerPanel>
  )
  if (expanded) {
    return (
      <div ref={setShell} className={chrome.shell}>
        <div className={chrome.card}>
          <ResizablePanelGroup orientation="horizontal" className="flex min-h-0 flex-1">
            <ResizablePanel minSize="22rem" className="min-w-0">
              <div className="flex h-full min-h-0 flex-col">
                <PlayerPanel
                  title={t("panels.scene")}
                  defaultOpen
                  className="flex min-h-0 flex-col data-[open=true]:min-h-64 data-[open=true]:flex-1">
                  <div className={chrome.stage}>{stageView}</div>
                </PlayerPanel>
                {transport}
                {status}
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle aria-label={t("controls.resizeTrace")} />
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
                  {eventMode ? queuePanel : null}
                  {tracePanel}
                </div>
              ) : (
                <TraceRail
                  title={traceTitle}
                  expand={t("controls.expand", { name: traceTitle })}
                  onOpen={() => setTraceOpen(true)}
                />
              )}
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      </div>
    )
  }

  return (
    <div className={cn(chrome.card, "my-8")}>
      <div className="flex min-w-0 flex-col">
        {stageView}
        {transport}
        {status}
      </div>
      {eventMode ? (
        <div className="border-tech-line border-t">
          {event ? (
            <>
              {queuePanel}
              {tracePanel}
            </>
          ) : (
            noEvents
          )}
        </div>
      ) : null}
    </div>
  )
}

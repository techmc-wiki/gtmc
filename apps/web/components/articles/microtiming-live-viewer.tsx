"use client"

import { eventFrames, LEAD_TICKS } from "@gtmc/microtiming/ponder"
import {
  buildQueueTimeline,
  type DoorHalf,
  type LiveManifest,
  type Pos,
} from "@gtmc/microtiming/wire"
import { BlockPos, IDENTITY_VIEW, Selection } from "@gtmc/ponder"
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { cn } from "@/lib/cn"
import { buildHints, type HintLabels, hintVisible } from "@/lib/microtiming/hints"
import { copyAsText, DEFAULT_LOG_FILTER, visibleStepIndices } from "@/lib/microtiming/log"
import { attachActionPicking, type PickableAction } from "@/lib/microtiming/pick"

import { MicrotimingActionHints } from "./microtiming-action-hints"
import { MicrotimingEventHints } from "./microtiming-event-hints"
import { MicrotimingLogPanel, TraceControls } from "./microtiming-log-panel"
import { PlayerPanel } from "./microtiming-panel"
import { MicrotimingParticleOverlay } from "./microtiming-particle-overlay"
import type { MicrotimingPonderViewerProps } from "./microtiming-ponder-viewer"
import { MicrotimingQueuePanel } from "./microtiming-queue"
import { MicrotimingViewControls } from "./microtiming-view-controls"
import { PonderTimeline } from "./ponder-timeline"
import PonderViewer from "./ponder-viewer"
import { LIVE_SPEEDS, useMicrotimingLive } from "./use-microtiming-live"

const NO_SUBSCRIBE = () => () => {}
const NO_SNAPSHOT = () => null
const NO_KEYFRAMES: number[] = []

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
  const track = useMemo(() => {
    if (!event) return null
    const { steps, view: trace } = event.projection
    const paced = visibleStepIndices(trace, steps, filter, lang)
    // Absolute ticks identify the displayed log rows; pacing only needs the tick within this scene.
    const localSteps = steps.map((step) => ({
      ...step,
      tick: step.tick - event.projection.tick + 1,
    }))
    return {
      paced,
      localSteps,
      frames: eventFrames(localSteps, paced),
      hints: buildHints(trace, steps).filter((hint) => hintVisible(hint, filter)),
      queue: buildQueueTimeline(event.queueSeed, steps, trace),
    }
  }, [event, filter, lang])
  useEffect(() => {
    if (!event || !track || !player || !stage.current) return
    const time = eventBoard.current === event ? player.getSnapshot().time : LEAD_TICKS
    stage.current.showEvent(
      event.cells,
      event.projection.core,
      track.localSteps,
      track.paced,
      locale,
    )
    if (time > LEAD_TICKS) player.seek(time)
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
    <div className={cn("flex min-w-0 flex-col", expanded && "min-h-0 flex-1")}>
      <div ref={container} className={cn("relative", expanded && "min-h-0 flex-1")}>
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
        {canClick && canvas && scene && actions.length > 0 ? (
          <MicrotimingActionHints
            canvas={canvas}
            scene={scene}
            view={view}
            actions={actions}
            boundsMin={boundsMin}
            onAction={onAction}
            leaving={false}
          />
        ) : null}
      </div>
      <div className="border-tech-line flex flex-wrap items-center gap-1 border-t px-2 py-2">
        <IconButton
          className="size-7"
          label={t(s.playing ? "controls.pause" : "controls.play")}
          onClick={s.togglePlaying}
          disabled={!running || !player}>
          {s.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </IconButton>
        <IconButton
          className="size-7"
          label={t("controls.reset")}
          onClick={s.reset}
          disabled={!ready || s.status.kind === "opening"}>
          <RotateCcw aria-hidden />
        </IconButton>
        {eventMode ? (
          <>
            <IconButton
              className="size-7"
              label={t("live.previousTick")}
              onClick={() => s.seek(cursor - 1)}
              disabled={!running || cursor <= s.oldest}>
              <ChevronLeft aria-hidden />
            </IconButton>
            <IconButton
              className="size-7"
              label={t("live.nextTick")}
              onClick={() => s.seek(cursor + 1)}
              disabled={!running || cursor >= s.newest}>
              <ChevronRight aria-hidden />
            </IconButton>
          </>
        ) : null}
        <div className="min-w-40 flex-1 px-1">
          <div className="text-tech-main-dark font-mono text-xs font-semibold tabular-nums">
            {t("stage.tick", { tick: cursor })}
          </div>
          {running && s.newest > s.oldest ? (
            <PonderTimeline
              time={cursor - s.oldest}
              totalTime={s.newest - s.oldest}
              keyframes={NO_KEYFRAMES}
              label={t("controls.tick")}
              onSeek={(offset) => s.seek(s.oldest + offset)}
            />
          ) : (
            <div className="h-6" />
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => s.seek(s.newest)}
          disabled={!running || cursor === s.newest}>
          {t("live.backToLatest")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={s.switchMode}
          disabled={!running}>
          {t(eventMode ? "live.tickMode" : "live.eventMode")}
        </Button>
        <select
          aria-label={t("live.speed")}
          className="border-tech-line bg-surface-overlay border px-2 py-1 font-mono text-xs"
          value={s.speed}
          disabled={eventMode}
          onChange={(e) =>
            s.setSpeed(LIVE_SPEEDS.find((speed) => speed === Number(e.target.value))!)
          }>
          {LIVE_SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed}×
            </option>
          ))}
        </select>
      </div>
      <div className="border-tech-line text-tech-main/70 flex flex-wrap items-center gap-2 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
        <span role={s.status.kind === "failed" ? "alert" : undefined}>
          {s.status.kind === "failed"
            ? t("live.failure", {
                tick: s.status.tick,
                code: s.status.code,
                message: s.status.message,
              })
            : t(s.status.kind === "opening" ? "live.opening" : "live.running")}
        </span>
        {running && s.playing && !eventMode && s.tps !== null && s.tps < 20 * s.speed ? (
          <span>{t("live.tps", { tps: s.tps })}</span>
        ) : null}
        {standaloneHref ? (
          <Link href={standaloneHref} className="hover:text-tech-signal ml-auto underline">
            {t("controls.openPage")}
          </Link>
        ) : null}
      </div>
    </div>
  )
  return (
    <div
      className={cn(
        "border-tech-line bg-surface-overlay flex w-full flex-col border",
        expanded ? "h-full min-h-0" : "my-8",
      )}>
      {stageView}
      {eventMode ? (
        <div className={cn("border-tech-line border-t", expanded && "max-h-[45%] overflow-auto")}>
          {event ? (
            <>
              <PlayerPanel
                title={t("panels.queue")}
                className="border-tech-line border-b"
                defaultOpen>
                <MicrotimingQueuePanel
                  queue={queue}
                  manifest={manifest}
                  onHover={onHover}
                  onSelectStep={seekStep}
                  label={label}
                />
              </PlayerPanel>
              <PlayerPanel
                title={t("panels.trace")}
                defaultOpen
                actions={
                  <TraceControls
                    filter={filter}
                    onFilterChange={setFilter}
                    onCopy={() => {
                      void navigator.clipboard.writeText(
                        copyAsText(event.projection.view, filter, lang),
                      )
                    }}
                    portal={null}
                    label={label}
                  />
                }>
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
                />
              </PlayerPanel>
            </>
          ) : (
            <p className="text-tech-main/55 px-2 py-3 font-mono text-xs">
              {t(s.target === null ? "live.noEvents" : "loading")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}

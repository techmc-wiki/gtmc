"use client"

import {
  LIVE_CHECKPOINT_EVERY,
  LIVE_MAX_CHECKPOINTS,
  type LiveManifest,
} from "@gtmc/microtiming/wire"
import { IDENTITY_VIEW } from "@gtmc/ponder"
import { useLocale, useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import { type LiveSource, publishedLiveSource } from "@/lib/microtiming/live-source"
import { DEFAULT_LOG_FILTER } from "@/lib/microtiming/log"

import { chromeOf } from "./microtiming-chrome"
import { LiveExpandedLayout, LiveInlineLayout } from "./microtiming-live-layout"
import { LiveQueuePanel, LiveTracePanel } from "./microtiming-live-panels"
import { LiveStage } from "./microtiming-live-stage"
import { LiveStatus } from "./microtiming-live-status"
import { buildLiveTrack, liveStepIndex, liveTimeline } from "./microtiming-live-track"
import { LiveTransport } from "./microtiming-live-transport"
import type { MicrotimingPonderViewerProps } from "./microtiming-ponder-viewer"
import { useLiveLogHover } from "./use-live-canvas-interactions"
import { useLiveEventBoard, useLiveEventFinish } from "./use-live-event-playback"
import { useLiveLabels } from "./use-live-labels"
import { useLiveTracePanel } from "./use-live-trace-panel"
import { type LiveSession, useMicrotimingLive } from "./use-microtiming-live"

const TIMELINE_TICKS = (LIVE_MAX_CHECKPOINTS - 1) * LIVE_CHECKPOINT_EVERY

type Props = Omit<MicrotimingPonderViewerProps, "manifest"> & { manifest: LiveManifest }

export default function MicrotimingLiveViewer({ root, manifest, expanded, standaloneHref }: Props) {
  const source = useMemo(() => publishedLiveSource(root, manifest), [root, manifest])
  const session = useMicrotimingLive(source)
  return (
    <LiveSimulation
      source={source}
      session={session}
      expanded={expanded}
      standaloneHref={standaloneHref}
      announceFailure
    />
  )
}

type LiveSimulationProps = Pick<Props, "expanded" | "standaloneHref"> & {
  source: LiveSource
  session: LiveSession
  /** Off when the caller shows its own alert for a failed session. */
  announceFailure: boolean
}

export function LiveSimulation({
  source,
  session: s,
  expanded,
  standaloneHref,
  announceFailure,
}: LiveSimulationProps) {
  const t = useTranslations("ponderPlayback")
  const locale = useLocale()
  const lang = locale === "zh" ? "zh" : "en"
  const { player, event, stage, snapshot, seekEvent } = s
  const deviceLost = s.status.kind === "device-lost"
  const [filter, setFilter] = useState(DEFAULT_LOG_FILTER)
  const { traceOpen, setTraceOpen, tracePanelRef } = useLiveTracePanel(expanded)
  const [shell, setShell] = useState<HTMLDivElement | null>(null)
  const boundsMin = source.bounds.min
  const scene = player?.getScene() ?? null
  const view = snapshot?.view ?? IDENTITY_VIEW
  const track = useMemo(
    () => (event ? buildLiveTrack(event, filter, lang) : null),
    [event, filter, lang],
  )
  const { pin, seekStep } = useLiveEventBoard({ track, player, stage, locale, seekEvent })
  useLiveEventFinish({ event, track, player, playing: s.playing, finishEvent: s.finishEvent })
  const steps = event?.projection.steps
  const time = snapshot?.time ?? 0
  const stepIndex = liveStepIndex(track, time, pin)
  const onHover = useLiveLogHover(scene, player, boundsMin)
  const { label, hintLabels } = useLiveLabels()
  const eventMode = s.mode === "event"
  const timeline = liveTimeline({
    history: s.history,
    target: s.target,
    tick: s.tick,
    oldest: s.oldest,
    newest: s.newest,
    track,
    steps,
    stepIndex,
    timelineTicks: TIMELINE_TICKS,
  })
  const chrome = chromeOf(expanded === true)
  const traceTitle = t("panels.trace")
  const noEventsText = t(s.target === null ? "live.noEvents" : "loading")
  const stageView = (
    <LiveStage
      overlayClass={chrome.overlay}
      session={s}
      expanded={expanded === true}
      view={view}
      boundsMin={boundsMin}
      hints={track && eventMode ? track.hints : null}
      hintLabels={hintLabels}
      stepIndex={stepIndex}
    />
  )
  const transport = deviceLost ? null : (
    <LiveTransport
      label={label}
      shell={shell}
      session={s}
      timeline={timeline}
      seekStep={seekStep}
    />
  )
  const status = deviceLost ? null : (
    <LiveStatus session={s} standaloneHref={standaloneHref} announceFailure={announceFailure} />
  )
  const queuePanel = (
    <LiveQueuePanel
      title={t("panels.queue")}
      track={track}
      stepIndex={stepIndex}
      currentTick={timeline.currentTick}
      fallbackTick={s.tick - 1}
      source={source}
      expanded={expanded}
      onHover={onHover}
      onSelectStep={seekStep}
      label={label}
    />
  )
  const tracePanel = (
    <LiveTracePanel
      title={traceTitle}
      expanded={expanded}
      traceOpen={traceOpen}
      onTraceOpenChange={setTraceOpen}
      eventMode={eventMode}
      track={track}
      filter={filter}
      onFilterChange={setFilter}
      lang={lang}
      stepIndex={stepIndex}
      playing={s.playing}
      shell={shell}
      label={label}
      onSelectStep={seekStep}
      onHover={onHover}
      eventModeHint={t("live.eventModeHint")}
      emptyText={noEventsText}
    />
  )
  const noEvents = (
    <p className="text-muted-foreground px-2 py-3 font-mono text-xs">{noEventsText}</p>
  )
  if (expanded) {
    return (
      <LiveExpandedLayout
        chrome={chrome}
        setShell={setShell}
        sceneTitle={t("panels.scene")}
        stage={stageView}
        transport={transport}
        status={status}
        queuePanel={queuePanel}
        tracePanel={tracePanel}
        eventMode={eventMode}
        traceOpen={traceOpen}
        onTraceOpenChange={setTraceOpen}
        tracePanelRef={tracePanelRef}
        traceTitle={traceTitle}
        resizeLabel={t("controls.resizeTrace")}
        expandLabel={t("controls.expand", { name: traceTitle })}
      />
    )
  }
  return (
    <LiveInlineLayout
      chrome={chrome}
      stage={stageView}
      transport={transport}
      status={status}
      queuePanel={queuePanel}
      tracePanel={tracePanel}
      noEvents={noEvents}
      eventMode={eventMode}
      hasEvent={event !== null}
    />
  )
}

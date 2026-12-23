"use client"

import {
  collectTranscript,
  createScene,
  type PonderResources,
  type PonderStoryBoard,
  type OverlaySnapshot,
  type SceneTranscript,
  type StructureTemplate,
} from "@gtmc/ponder"
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react"
import type { Gpu } from "vgpu"

import { PonderItemIcon } from "@/components/articles/ponder-item-icon"
import { PonderOverlay } from "@/components/articles/ponder-overlay"
import { PonderTimeline } from "@/components/articles/ponder-timeline"
import {
  RedstoneDisplayCredit,
  RedstoneDisplayToggle,
} from "@/components/articles/redstone-display"
import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"
import { getAtlasTexture, getSharedGpu } from "@/lib/gpu/shared"
import {
  loadPonderResources,
  loadPonderTextures,
  type PonderTextures,
} from "@/lib/ponder/render/loader"
import { PonderPlayer } from "@/lib/ponder/render/player"
import type { PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import type { PonderSceneSource } from "@/lib/ponder/render/source"
import { restoreRedstoneDisplay } from "@/lib/redstone-display/store"
import { useRedstoneDisplayPack } from "@/lib/redstone-display/use-redstone-display"

export interface PonderViewerProps {
  source: PonderSceneSource
  onPlayer?: (player: PonderPlayer | null) => void
  /** Reports the WebGPU canvas while it exists, for overlays that must align with it. */
  onCanvas?: (canvas: HTMLCanvasElement | null) => void
  /** The host navigates scenes; an untitled scene then gets no header row. */
  externalNavigation?: boolean
  /** The host draws the timeline, border and spacing around the stage, which is then 4:3. */
  externalTimeline?: boolean
  /** Fill the parent's height instead of a 16:9 box, for a fullscreen host. */
  fill?: boolean
  /** Play once the stage is half visible; a host that owns playback turns this off. */
  autoPlay?: boolean
}

type LoadedScene = {
  storyBoards: PonderStoryBoard[]
  templates: StructureTemplate[]
  resources: PonderResources
}

type LoadMode = "loading" | "ready" | "unsupported" | "failed"

type TranscriptResult =
  | { ok: true; transcripts: SceneTranscript[] }
  | { ok: false; message: string }

const EMPTY_SUBSCRIBE = () => () => {}
const NULL_SNAPSHOT = () => null

function formatTime(ticks: number): string {
  const seconds = Math.floor(Math.max(ticks, 0) / 20)
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`
}

function collectTranscripts(scene: LoadedScene, locale: string): SceneTranscript[] {
  return scene.storyBoards.map((storyBoard, index) => {
    const template = scene.templates[index]
    if (!template) return { title: "", steps: [] }
    return collectTranscript(createScene(storyBoard, template, scene.resources), locale)
  })
}

async function loadScene(source: PonderSceneSource, locale: string): Promise<LoadedScene> {
  const { resources } = await loadPonderResources()
  return { ...(await source.load(resources, locale)), resources }
}

async function loadInitialTextures(): Promise<PonderTextures> {
  const pack = await restoreRedstoneDisplay()
  try {
    return await loadPonderTextures(pack)
  } catch {
    // Start in vanilla. `usePonderTextures` tries the pack once more and reports the failure.
    return loadPonderResources()
  }
}

export default function PonderViewer({
  source,
  onPlayer,
  onCanvas,
  externalNavigation,
  externalTimeline,
  fill,
  autoPlay = true,
}: PonderViewerProps) {
  const t = useTranslations("PonderViewer")
  const locale = useLocale()
  const scene = usePonderSceneLoad(source, locale, onPlayer, onCanvas)
  usePonderVisibility(scene.containerRef, scene.autoPlayedRef, scene.player, autoPlay)
  usePonderTextures(scene.player)
  const snapshot = usePlayerSnapshot(scene.player)
  const actions = usePlayerActions(scene.player, snapshot)
  const getTranscripts = scene.collectTranscripts
  const deviceLost = snapshot?.status === "device-lost"
  const lostTranscripts = useMemo(
    () => (deviceLost ? getTranscripts() : null),
    [deviceLost, getTranscripts],
  )

  if (scene.mode === "failed") {
    return <PonderFailure message={scene.loadError} label={t("loadFailed")} />
  }
  if (lostTranscripts && !lostTranscripts.ok) {
    return <PonderFailure message={lostTranscripts.message} label={t("loadFailed")} />
  }
  if (scene.mode === "unsupported" || deviceLost) {
    return (
      <PonderTranscript
        transcripts={
          scene.transcripts ?? (lostTranscripts?.ok ? lostTranscripts.transcripts : null)
        }
        notice={t(scene.mode === "unsupported" ? "webgpuUnavailable" : "deviceLost")}
      />
    )
  }

  return (
    <PonderReadyView
      ready={scene.mode === "ready"}
      snapshot={snapshot}
      containerRef={scene.containerRef}
      canvasRef={scene.canvasRef}
      onPlayPause={actions.playPause}
      onReplay={actions.replay}
      onSeek={actions.seek}
      onPrevious={() => actions.goToScene(-1)}
      onNext={() => actions.goToScene(1)}
      externalNavigation={externalNavigation}
      externalTimeline={externalTimeline}
      fill={fill}
    />
  )
}

function usePonderSceneLoad(
  source: PonderSceneSource,
  locale: string,
  onPlayer?: (player: PonderPlayer | null) => void,
  onCanvas?: (canvas: HTMLCanvasElement | null) => void,
) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const autoPlayedRef = useRef(false)
  const onPlayerRef = useRef(onPlayer)

  useEffect(() => {
    onPlayerRef.current = onPlayer
  }, [onPlayer])

  const onCanvasRef = useRef(onCanvas)

  useEffect(() => {
    onCanvasRef.current = onCanvas
  }, [onCanvas])

  const [mode, setMode] = useState<LoadMode>("loading")
  const [loadError, setLoadError] = useState("")
  const [transcripts, setTranscripts] = useState<SceneTranscript[] | null>(null)
  const [player, setPlayer] = useState<PonderPlayer | null>(null)
  const loadedSceneRef = useRef<LoadedScene | null>(null)

  const collectLoadedTranscripts = useCallback((): TranscriptResult => {
    const loadedScene = loadedSceneRef.current
    if (!loadedScene) return { ok: false, message: "The scene is not loaded" }
    try {
      return { ok: true, transcripts: collectTranscripts(loadedScene, locale) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }, [locale])

  const showTranscript = useCallback(() => {
    const result = collectLoadedTranscripts()
    if (!result.ok) {
      setLoadError(result.message)
      setMode("failed")
      return
    }
    setTranscripts(result.transcripts)
    setMode("unsupported")
  }, [collectLoadedTranscripts])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    onCanvasRef.current?.(canvas)
    let cancelled = false
    let created: PonderPlayer | null = null

    const fail = (message: string) => {
      if (cancelled) return
      setLoadError(message)
      setMode("failed")
    }

    void (async () => {
      try {
        const [loadedScene, textures] = await Promise.all([
          loadScene(source, locale),
          navigator.gpu ? loadInitialTextures() : null,
        ])
        if (cancelled) return
        loadedSceneRef.current = loadedScene

        if (!textures) {
          showTranscript()
          return
        }

        let gpu: Gpu
        try {
          gpu = await getSharedGpu()
        } catch {
          showTranscript()
          return
        }
        if (cancelled) return

        const atlas = getAtlasTexture(gpu, textures.atlasKey, textures.atlas)
        created = new PonderPlayer({
          canvas,
          storyBoards: loadedScene.storyBoards,
          templates: loadedScene.templates,
          resources: loadedScene.resources,
          drawResources: textures.resources,
          gpuAssets: { gpu, texture: atlas.texture, sampler: atlas.sampler },
          locale,
        })
        if (cancelled) {
          created.dispose()
          created = null
          return
        }
        setPlayer(created)
        onPlayerRef.current?.(created)
        setMode("ready")
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error))
      }
    })()

    return () => {
      cancelled = true
      onCanvasRef.current?.(null)
      loadedSceneRef.current = null
      const disposed = created
      created = null
      disposed?.dispose()
      setPlayer((current) => (current === disposed ? null : current))
      onPlayerRef.current?.(null)
    }
  }, [source, locale, showTranscript])

  return {
    containerRef,
    canvasRef,
    autoPlayedRef,
    mode,
    loadError,
    transcripts,
    collectTranscripts: collectLoadedTranscripts,
    player,
  }
}

/** Follows the site-wide display switch without touching playback or the camera. */
function usePonderTextures(player: PonderPlayer | null): void {
  const pack = useRedstoneDisplayPack()

  useEffect(() => {
    if (!player) return
    let current = true
    void (async () => {
      try {
        const { resources, atlas, atlasKey } = await loadPonderTextures(pack)
        if (!current || player.getSnapshot().status === "device-lost") return
        player.setTextures(getAtlasTexture(player.gpu, atlasKey, atlas).texture, resources)
      } catch (error) {
        if (current) console.error("Redstone display textures:", error)
      }
    })()
    return () => {
      current = false
    }
  }, [player, pack])
}

function usePonderVisibility(
  containerRef: RefObject<HTMLDivElement | null>,
  autoPlayedRef: RefObject<boolean>,
  player: PonderPlayer | null,
  autoPlay: boolean,
): void {
  useEffect(() => {
    if (!player) return
    const container = containerRef.current
    if (!container) return

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        player.setVisible(entry.isIntersecting)
        if (!autoPlay || entry.intersectionRatio < 0.5 || autoPlayedRef.current) return
        autoPlayedRef.current = true
        if (!reduceMotion) player.play()
      },
      { threshold: [0, 0.5] },
    )
    observer.observe(container)
    return () => observer.disconnect()
  }, [autoPlay, autoPlayedRef, containerRef, player])
}

function usePlayerSnapshot(player: PonderPlayer | null): PonderPlayerSnapshot | null {
  return useSyncExternalStore(
    player ? player.subscribe : EMPTY_SUBSCRIBE,
    player ? player.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  )
}

function usePlayerActions(player: PonderPlayer | null, snapshot: PonderPlayerSnapshot | null) {
  const seek = useCallback(
    (tick: number) => {
      player?.seek(tick)
    },
    [player],
  )

  const replay = useCallback(() => {
    if (!player) return
    player.seek(0)
    player.play()
  }, [player])

  const goToScene = useCallback(
    (delta: number) => {
      if (!player || !snapshot) return
      const next = snapshot.index + delta
      if (next < 0 || next >= snapshot.count) return
      player.setIndex(next)
    },
    [player, snapshot],
  )

  const playPause = useCallback(() => {
    if (!player) return
    if (snapshot?.playing) player.pause()
    else player.play()
  }, [player, snapshot])

  return { seek, replay, goToScene, playPause }
}

function PonderFailure({ message, label }: { message: string; label: string }) {
  return (
    <figure className="border-border my-8 w-full border">
      <div className="px-4 py-6">
        <p className="text-foreground text-sm font-semibold">{label}</p>
        <p className="text-muted-foreground mt-2 font-mono text-xs whitespace-pre-wrap">
          {message}
        </p>
      </div>
    </figure>
  )
}

function PonderTranscript({
  transcripts,
  notice,
}: {
  transcripts: SceneTranscript[] | null
  notice: string
}) {
  return (
    <figure className="border-border my-8 w-full border">
      <div className="px-4 py-6">
        <p className="text-muted-foreground text-sm">{notice}</p>
        {transcripts?.map((transcript) => (
          <div key={transcript.title}>
            <h3 className="display-title text-foreground mt-4 text-lg tracking-tight">
              {transcript.title}
            </h3>
            <ol className="text-muted-foreground mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
              {transcript.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </figure>
  )
}

/** The stage box: the canvas and the overlay layer the player paints on. */
function PonderStage({
  ready,
  title,
  snapshot,
  containerRef,
  canvasRef,
  fill,
  externalTimeline,
}: {
  ready: boolean
  title: string
  snapshot: PonderPlayerSnapshot | null
  containerRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  fill?: boolean
  externalTimeline?: boolean
}): ReactNode {
  return (
    <div
      ref={containerRef}
      className={cn(
        "relative w-full",
        fill ? "min-h-0 flex-1" : externalTimeline ? "aspect-[4/3]" : "aspect-video",
      )}>
      <canvas ref={canvasRef} aria-hidden className="bg-background block size-full" />
      <span className="sr-only">{title}</span>
      {externalTimeline ? null : <RedstoneDisplayCredit className="absolute right-2 bottom-2" />}
      <div className="pointer-events-none absolute inset-0">
        {ready ? <PonderOverlay snapshot={snapshot?.overlay ?? EMPTY_OVERLAY} /> : null}
      </div>
    </div>
  )
}

function PonderReadyView({
  ready,
  snapshot,
  containerRef,
  canvasRef,
  onPlayPause,
  onReplay,
  onSeek,
  onPrevious,
  onNext,
  externalNavigation,
  externalTimeline,
  fill,
}: {
  ready: boolean
  snapshot: PonderPlayerSnapshot | null
  containerRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  onPlayPause: () => void
  onReplay: () => void
  onSeek: (tick: number) => void
  onPrevious: () => void
  onNext: () => void
  externalNavigation?: boolean
  externalTimeline?: boolean
  fill?: boolean
}): ReactNode {
  const title = snapshot?.title ?? ""
  const component = snapshot?.component ?? null
  // A host that owns navigation (the simulation viewer) has untitled scenes: no header row at all.
  const header = !externalNavigation || title !== "" || component !== null

  return (
    <figure
      className={
        fill
          ? "bg-overlay flex h-full w-full flex-col"
          : externalTimeline
            ? "bg-overlay w-full"
            : "border-border bg-overlay my-8 w-full border"
      }
      aria-busy={ready ? undefined : true}>
      {ready && header ? (
        <PonderHeader
          snapshot={snapshot}
          onPrevious={onPrevious}
          onNext={onNext}
          externalNavigation={externalNavigation}
        />
      ) : null}

      <PonderStage
        ready={ready}
        title={title}
        snapshot={snapshot}
        containerRef={containerRef}
        canvasRef={canvasRef}
        fill={fill}
        externalTimeline={externalTimeline}
      />

      {ready && !externalTimeline ? (
        <PonderControls
          snapshot={snapshot}
          onPlayPause={onPlayPause}
          onReplay={onReplay}
          onSeek={onSeek}
        />
      ) : null}
    </figure>
  )
}

function PonderHeader({
  snapshot,
  onPrevious,
  onNext,
  externalNavigation,
}: {
  snapshot: PonderPlayerSnapshot | null
  onPrevious: () => void
  onNext: () => void
  externalNavigation?: boolean
}): ReactNode {
  const t = useTranslations("PonderViewer")
  const title = snapshot?.title ?? ""
  const component = snapshot?.component ?? null
  const index = snapshot?.index ?? 0
  const count = snapshot?.count ?? 0

  return (
    <div className="border-border flex items-center gap-2 border-b px-3 py-2">
      {component ? <PonderItemIcon item={component} className="size-8" /> : null}
      <h3 className="display-title text-foreground min-w-0 flex-1 truncate text-lg tracking-tight">
        {title}
      </h3>
      {externalNavigation ? null : (
        <>
          <span className="text-muted-foreground font-mono text-xs tracking-wider">
            {index + 1} / {count}
          </span>
          {count > 1 ? (
            <div className="flex items-center">
              <IconButton label={t("previousScene")} onClick={onPrevious} disabled={index <= 0}>
                <ChevronLeft aria-hidden />
              </IconButton>
              <IconButton label={t("nextScene")} onClick={onNext} disabled={index >= count - 1}>
                <ChevronRight aria-hidden />
              </IconButton>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

const EMPTY_OVERLAY: OverlaySnapshot = { texts: [], inputs: [] }

function PonderControls({
  snapshot,
  onPlayPause,
  onReplay,
  onSeek,
}: {
  snapshot: PonderPlayerSnapshot | null
  onPlayPause: () => void
  onReplay: () => void
  onSeek: (tick: number) => void
}) {
  const t = useTranslations("PonderViewer")
  const playing = snapshot?.playing ?? false
  const finished = snapshot?.finished ?? false
  const time = snapshot?.time ?? 0
  const totalTime = snapshot?.totalTime ?? 0

  const playLabel = finished ? t("replay") : playing ? t("pause") : t("play")
  const PlayIcon = finished ? Play : playing ? Pause : Play

  return (
    <div className="border-border flex items-center gap-2 border-t px-3 py-2">
      <IconButton label={playLabel} onClick={onPlayPause}>
        <PlayIcon aria-hidden />
      </IconButton>
      <IconButton label={t("replay")} onClick={onReplay}>
        <RotateCcw aria-hidden />
      </IconButton>
      <RedstoneDisplayToggle />
      <PonderTimeline
        time={time}
        totalTime={totalTime}
        keyframes={snapshot?.keyframes ?? []}
        label={t("timeline")}
        onSeek={onSeek}
      />
      <span className="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
        {formatTime(time)} / {formatTime(totalTime)}
      </span>
    </div>
  )
}

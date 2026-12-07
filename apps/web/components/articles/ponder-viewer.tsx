"use client"

import {
  collectTranscript,
  createScene,
  type PonderResources,
  type PonderStoryBoard,
  type SceneTranscript,
  type StructureTemplate,
} from "@gtmc/ponder"
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { Gpu } from "vgpu"

import { PonderItemIcon } from "@/components/articles/ponder-item-icon"
import { PonderOverlay } from "@/components/articles/ponder-overlay"
import { PonderTimeline } from "@/components/articles/ponder-timeline"
import { IconButton } from "@/components/ui/icon-button"
import { getAtlasTexture, getSharedGpu } from "@/lib/ponder/render/gpu"
import { loadPonderModule, loadPonderResources } from "@/lib/ponder/render/loader"
import { PonderPlayer } from "@/lib/ponder/render/player"
import { useTheme } from "@/lib/theme"

export interface PonderViewerProps {
  src: string
}

type LoadedScene = {
  storyBoards: PonderStoryBoard[]
  templates: StructureTemplate[]
  resources: PonderResources
}

type LoadMode = "loading" | "ready" | "unsupported" | "failed"

const EMPTY_SUBSCRIBE = () => () => {}
const NULL_SNAPSHOT = () => null

function formatTime(ticks: number): string {
  const seconds = Math.floor(Math.max(ticks, 0) / 20)
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`
}

function firstTranscript(scene: LoadedScene, locale: string): SceneTranscript {
  const [storyBoard] = scene.storyBoards
  const [template] = scene.templates
  if (!storyBoard || !template) return { title: "", steps: [] }
  return collectTranscript(createScene(storyBoard, template, scene.resources), locale)
}

export default function PonderViewer({ src }: PonderViewerProps) {
  const t = useTranslations("PonderViewer")
  const locale = useLocale()
  const { resolvedTheme } = useTheme()

  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const autoPlayedRef = useRef(false)

  const [mode, setMode] = useState<LoadMode>("loading")
  const [error, setError] = useState("")
  const [transcript, setTranscript] = useState<SceneTranscript | null>(null)
  const [player, setPlayer] = useState<PonderPlayer | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let created: PonderPlayer | null = null

    const fallBackToTranscript = (scene: LoadedScene) => {
      try {
        const next = firstTranscript(scene, locale)
        if (cancelled) return
        setTranscript(next)
        setMode("unsupported")
      } catch (error) {
        if (cancelled) return
        setError(error instanceof Error ? error.message : String(error))
        setMode("failed")
      }
    }

    void (async () => {
      try {
        const loaded = await loadPonderResources()
        const scene = await loadPonderModule(src, loaded.resources)
        if (cancelled) return
        const loadedScene: LoadedScene = { ...scene, resources: loaded.resources }

        if (typeof navigator === "undefined" || !navigator.gpu) {
          fallBackToTranscript(loadedScene)
          return
        }

        let gpu: Gpu
        try {
          gpu = await getSharedGpu()
        } catch {
          fallBackToTranscript(loadedScene)
          return
        }
        if (cancelled) return

        const atlas = getAtlasTexture(gpu, loaded.atlas)
        created = new PonderPlayer({
          canvas,
          storyBoards: loadedScene.storyBoards,
          templates: loadedScene.templates,
          resources: loadedScene.resources,
          gpuAssets: { gpu, texture: atlas.texture, sampler: atlas.sampler },
          locale,
        })
        if (cancelled) {
          created.dispose()
          created = null
          return
        }
        setPlayer(created)
        setMode("ready")
      } catch (error) {
        if (cancelled) return
        setError(error instanceof Error ? error.message : String(error))
        setMode("failed")
      }
    })()

    return () => {
      cancelled = true
      const disposed = created
      created = null
      disposed?.dispose()
      setPlayer((current) => (current === disposed ? null : current))
    }
  }, [src, locale])

  useEffect(() => {
    if (!player) return
    player.setBackground(resolvedTheme === "dark" ? 0x101826 : 0xf5f4ef)
  }, [player, resolvedTheme])

  useEffect(() => {
    if (!player) return
    const container = containerRef.current
    if (!container) return

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        const visible = entry.intersectionRatio >= 0.5
        player.setVisible(visible)
        if (visible && !autoPlayedRef.current) {
          autoPlayedRef.current = true
          if (!reduceMotion) player.play()
        }
      },
      { threshold: [0.5] },
    )
    observer.observe(container)
    return () => observer.disconnect()
  }, [player])

  const subscribe = player ? player.subscribe : EMPTY_SUBSCRIBE
  const snapshot = useSyncExternalStore(
    subscribe,
    player ? player.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  )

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

  if (mode === "failed") {
    return (
      <figure className="border-tech-line my-8 w-full border">
        <div className="px-4 py-6">
          <p className="text-tech-main-dark text-sm font-semibold">{t("loadFailed")}</p>
          <p className="text-tech-main/70 mt-2 font-mono text-xs whitespace-pre-wrap">{error}</p>
        </div>
      </figure>
    )
  }

  if (mode === "unsupported") {
    return (
      <figure className="border-tech-line my-8 w-full border">
        <div className="px-4 py-6">
          <p className="text-tech-main/70 text-sm">{t("webgpuUnavailable")}</p>
          {transcript ? (
            <>
              <h3 className="display-title text-tech-main-dark mt-4 text-lg tracking-tight">
                {transcript.title}
              </h3>
              <ol className="text-tech-main mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
                {transcript.steps.map((step, index) => (
                  <li key={`${index}-${step}`}>{step}</li>
                ))}
              </ol>
            </>
          ) : null}
        </div>
      </figure>
    )
  }

  const playing = snapshot?.playing ?? false
  const finished = snapshot?.finished ?? false
  const time = snapshot?.time ?? 0
  const totalTime = snapshot?.totalTime ?? 0
  const index = snapshot?.index ?? 0
  const count = snapshot?.count ?? 0
  const title = snapshot?.title ?? ""
  const component = snapshot?.component ?? null
  const keyframes = snapshot?.keyframes ?? []
  const overlay = snapshot?.overlay ?? { texts: [], inputs: [] }

  const playLabel = finished ? t("replay") : playing ? t("pause") : t("play")
  const PlayIcon = finished ? RotateCcw : playing ? Pause : Play

  return (
    <figure
      className="border-tech-line bg-surface-overlay my-8 w-full border"
      aria-busy={mode === "loading" ? true : undefined}>
      {mode === "ready" ? (
        <div key="header" className="border-tech-line flex items-center gap-2 border-b px-3 py-2">
          {component ? <PonderItemIcon item={component} className="size-8" /> : null}
          <h3 className="display-title text-tech-main-dark min-w-0 flex-1 truncate text-lg tracking-tight">
            {title}
          </h3>
          <span className="text-tech-main/70 font-mono text-xs tracking-wider">
            {index + 1} / {count}
          </span>
          {count > 1 ? (
            <div className="flex items-center">
              <IconButton
                className="size-7"
                label={t("previousScene")}
                onClick={() => goToScene(-1)}
                disabled={index <= 0}>
                <ChevronLeft aria-hidden />
              </IconButton>
              <IconButton
                className="size-7"
                label={t("nextScene")}
                onClick={() => goToScene(1)}
                disabled={index >= count - 1}>
                <ChevronRight aria-hidden />
              </IconButton>
            </div>
          ) : null}
        </div>
      ) : null}

      <div key="stage" ref={containerRef} className="relative aspect-video w-full">
        <canvas ref={canvasRef} aria-hidden className="block size-full" />
        <span className="sr-only">{title}</span>
        <div className="pointer-events-none absolute inset-0">
          {mode === "ready" ? <PonderOverlay snapshot={overlay} /> : null}
        </div>
      </div>

      {mode === "ready" ? (
        <div key="footer" className="border-tech-line flex items-center gap-2 border-t px-3 py-2">
          <IconButton
            className="size-7"
            label={playLabel}
            onClick={() => (playing ? player?.pause() : player?.play())}>
            <PlayIcon aria-hidden />
          </IconButton>
          <IconButton className="size-7" label={t("replay")} onClick={replay}>
            <RotateCcw aria-hidden />
          </IconButton>
          <PonderTimeline
            time={time}
            totalTime={totalTime}
            keyframes={keyframes}
            label={t("timeline")}
            onSeek={seek}
          />
          <span className="text-tech-main/70 shrink-0 font-mono text-xs tabular-nums">
            {formatTime(time)} / {formatTime(totalTime)}
          </span>
        </div>
      ) : null}
    </figure>
  )
}

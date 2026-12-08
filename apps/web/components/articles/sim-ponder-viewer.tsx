"use client"

import {
  type CoreHalf,
  EVENT_LEAD_TICKS,
  leadTicks,
  loadBranchCore,
  loadBranchSteps,
  loadBranchView,
  loadSimPublication,
  type PlayMode,
  type SceneLead,
  type SimPublication,
} from "@gtmc/microtiming/ponder"
import type { Core, Pos, Sha, Step, TraceViewFrame } from "@gtmc/microtiming/wire"
import { BlockPos, Selection } from "@gtmc/ponder"
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import {
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { IconButton } from "@/components/ui/icon-button"
import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import { policyOf, type NodeAction } from "@/lib/ponder/sim/graph"
import {
  buildLogRows,
  copyAsText,
  DEFAULT_LOG_FILTER,
  type LogFilter,
  stepVisible,
  visibleEventIds,
} from "@/lib/ponder/sim/log"
import { pickAction } from "@/lib/ponder/sim/pick"
import { type SimSceneSource, simSceneSource } from "@/lib/ponder/sim/source"

import { PonderTimeline } from "./ponder-timeline"
import PonderViewer from "./ponder-viewer"
import { SimLogPanel } from "./sim-log-panel"
import { SimParticleOverlay } from "./sim-particle-overlay"

export interface SimPonderViewerProps {
  /** Publication base URL, for example `/sim/<sha256>`. */
  root: string
}

type Status = "waiting" | "playing" | "finished" | "lapLimit"

/** One fetched run: its core, its ordered steps, and its typed trace view. */
interface RunData {
  readonly branchId: Sha
  readonly half: CoreHalf
  readonly core: Core
  readonly steps: Step[]
  readonly view: TraceViewFrame[]
}

interface ActiveBranch {
  readonly id: Sha
  readonly half: CoreHalf
  readonly lead: SceneLead
}

interface HistoryEntry {
  readonly id: string
  readonly label: string
}

const EMPTY_SUBSCRIBE = () => () => {}
const NULL_SNAPSHOT = () => null
const MAX_CACHED_RUNS = 8
const MAX_HISTORY = 64
const MAX_LAPS = 8
const HOVER_SLOT = "log-hover"

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Last step at or before a cumulative write count; `-1` when none has run yet. */
function stepAtWrites(steps: readonly Step[], writes: number): number {
  let index = -1
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i]
    if (!step || step.writes > writes) break
    index = i
  }
  return index
}

/** Last step at or before a game tick; `-1` when none has run yet. */
function stepAtTick(steps: readonly Step[], tick: number): number {
  let index = -1
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i]
    if (!step || step.tick > tick) break
    index = i
  }
  return index
}

function usePlayerSnapshot(player: PonderPlayer | null): PonderPlayerSnapshot | null {
  return useSyncExternalStore(
    player ? player.subscribe : EMPTY_SUBSCRIBE,
    player ? player.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  )
}

const NO_SUBSCRIBE = () => () => {}
const GPU_SERVER_SNAPSHOT = (): null => null
function gpuSnapshot(): boolean | null {
  return typeof navigator === "undefined" ? null : Boolean(navigator.gpu)
}

/**
 * The viewer's own canvas, tracked through DOM mutations.
 *
 * The canvas is owned by `PonderViewer`, so it can only be observed rather
 * than rendered here; the external store keeps the read out of render.
 */
function useWrapperCanvas(container: RefObject<HTMLDivElement | null>): HTMLCanvasElement | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const element = container.current
      if (!element) return () => {}
      const observer = new MutationObserver(onChange)
      observer.observe(element, { childList: true, subtree: true })
      return () => observer.disconnect()
    },
    [container],
  )
  const getSnapshot = useCallback(
    () => container.current?.querySelector("canvas") ?? null,
    [container],
  )
  return useSyncExternalStore(subscribe, getSnapshot, GPU_SERVER_SNAPSHOT)
}

/**
 * Plays one published simulation: the state graph, branch scenes built on
 * demand, both time granularities, and the log of the active run.
 *
 * The player owns scenes and camera; this component owns the graph state
 * machine, the scene index registry, and every reader-facing control.
 */
export default function SimPonderViewer({ root }: SimPonderViewerProps) {
  // A different publication is a fresh session; remount so no stale run state leaks.
  return <SimulationSession key={root} root={root} />
}

function SimulationSession({ root }: SimPonderViewerProps) {
  const t = useTranslations("ponderPlayback")
  const locale = useLocale()
  const lang: "zh" | "en" = locale === "zh" ? "zh" : "en"

  const label = useCallback(
    (key: string, fallback: string, values?: Record<string, string | number>): string => {
      let raw: string
      try {
        raw = values ? t(key, values) : t(key)
      } catch {
        raw = fallback
      }
      const template =
        raw === key || raw.endsWith(`.${key}`) || raw.startsWith("ponderPlayback.") ? fallback : raw
      if (!values) return template
      return template.replaceAll(/\{(\w+)\}/g, (match, name: string) =>
        name in values ? String(values[name]) : match,
      )
    },
    [t],
  )

  const [publication, setPublication] = useState<SimPublication | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [player, setPlayer] = useState<PonderPlayer | null>(null)
  const gpuAvailable = useSyncExternalStore(NO_SUBSCRIBE, gpuSnapshot, GPU_SERVER_SNAPSHOT)

  const [nodeId, setNodeId] = useState("")
  const [status, setStatus] = useState<Status>("waiting")
  const [mode, setMode] = useState<PlayMode>("tick")
  const [laps, setLaps] = useState(0)
  const [activeBranch, setActiveBranch] = useState<ActiveBranch | null>(null)
  const [activeRun, setActiveRun] = useState<RunData | null>(null)
  const [trail, setTrail] = useState<{ action: string; to: Sha }[]>([])
  const [filter, setFilter] = useState<LogFilter>(DEFAULT_LOG_FILTER)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [activeHistoryId, setActiveHistoryId] = useState("")
  const playbackRunIdRef = useRef("")
  const [panelRun, setPanelRun] = useState<RunData | null>(null)
  const [panelLoading, setPanelLoading] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)

  const playerRef = useRef<PonderPlayer | null>(null)
  const publicationRef = useRef<SimPublication | null>(null)
  const localeRef = useRef(locale)
  const modeRef = useRef<PlayMode>(mode)
  const runsRef = useRef(new Map<string, RunData>())
  const inflightRef = useRef(new Map<string, Promise<RunData>>())
  const sceneCacheRef = useRef<{ player: PonderPlayer; scenes: Map<string, number> } | null>(null)
  const historyCountRef = useRef(0)
  const finishedHandledRef = useRef(false)
  const startingRef = useRef(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const canvasEl = useWrapperCanvas(wrapperRef)

  useEffect(() => {
    localeRef.current = locale
  }, [locale])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  const snapshot = usePlayerSnapshot(player)
  const deviceLost = snapshot?.status === "device-lost"
  const source = useMemo(() => (publication ? simSceneSource(publication) : null), [publication])
  const sourceRef = useRef<SimSceneSource | null>(null)

  useEffect(() => {
    sourceRef.current = source
  }, [source])

  // Both granularities read the player's clock, so a seek is the only writer.
  // Event scenes hold the source state for `EVENT_LEAD_TICKS`, then one tick per write.
  const leadOffset = mode === "event" ? EVENT_LEAD_TICKS : leadTicks(activeBranch?.lead ?? "fade")
  const playTime = snapshot ? Math.max(0, Math.round(snapshot.time)) : 0
  const tickIndex = activeRun
    ? Math.min(Math.max(playTime - leadOffset, 0), activeRun.core.frames.length)
    : 0
  const stepIndex = activeRun
    ? mode === "event"
      ? stepAtWrites(activeRun.steps, Math.max(playTime - EVENT_LEAD_TICKS, -1))
      : stepAtWrites(activeRun.steps, playTime)
    : -1

  const policy = useMemo(() => {
    if (!publication || !nodeId) return null
    try {
      return policyOf(publication.manifest, nodeId)
    } catch {
      return null
    }
  }, [publication, nodeId])

  const blockAt = useMemo(() => {
    const map = new Map<string, string>()
    if (!publication) return map
    for (const [id, positions] of Object.entries(publication.manifest.blockIndexes)) {
      for (const position of positions) map.set(position.join(), id)
    }
    return map
  }, [publication])

  // Load the publication, then resolve the source's resources through the viewer.
  useEffect(() => {
    let cancelled = false
    void loadSimPublication(root)
      .then((loaded) => {
        if (cancelled) return
        publicationRef.current = loaded
        setPublication(loaded)
        setNodeId(loaded.manifest.defaultRootNodeId)
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      })

    return () => {
      cancelled = true
    }
  }, [root])

  const handlePlayer = useCallback((next: PonderPlayer | null) => {
    playerRef.current = next
    if (sceneCacheRef.current && sceneCacheRef.current.player !== next) sceneCacheRef.current = null
    setPlayer(next)
  }, [])

  const loadRun = useCallback(
    async (branchId: Sha, half: CoreHalf): Promise<RunData> => {
      const loaded = publicationRef.current
      if (!loaded) throw new Error(`publication at ${root}: manifest is not loaded`)
      const key = `${branchId}:${half}`

      const cache = runsRef.current
      const cached = cache.get(key)
      if (cached) {
        cache.delete(key)
        cache.set(key, cached)
        return cached
      }

      const pending = inflightRef.current.get(key)
      if (pending) return pending

      const branch = loaded.manifest.branches[branchId]
      if (!branch) throw new Error(`publication at ${root}: unknown branch ${branchId}`)

      const task = Promise.all([
        loadBranchCore(root, branch, half),
        loadBranchSteps(root, branch, half),
        loadBranchView(root, branch, half),
      ]).then(([core, steps, view]): RunData => {
        const run: RunData = { branchId, half, core, steps, view }
        cache.set(key, run)
        while (cache.size > MAX_CACHED_RUNS) {
          const oldest = cache.keys().next()
          if (oldest.done) break
          cache.delete(oldest.value)
        }
        return run
      })

      inflightRef.current.set(key, task)
      try {
        return await task
      } finally {
        inflightRef.current.delete(key)
      }
    },
    [root],
  )

  const ensureScene = useCallback(
    async (
      branchId: Sha,
      half: CoreHalf,
      playMode: PlayMode,
      lead: SceneLead,
    ): Promise<{ index: number; run: RunData }> => {
      const current = playerRef.current
      const sceneSource = sourceRef.current
      const loaded = publicationRef.current
      if (!current || !sceneSource || !loaded) {
        throw new Error(`publication at ${root}: viewer is not ready`)
      }

      const run = await loadRun(branchId, half)
      let cache = sceneCacheRef.current
      if (!cache || cache.player !== current) {
        cache = { player: current, scenes: new Map() }
        sceneCacheRef.current = cache
      }

      const key = `${branchId}:${playMode}:${half}:${lead}`
      const existing = cache.scenes.get(key)
      if (existing !== undefined) return { index: existing, run }

      const branch = loaded.manifest.branches[branchId]
      if (!branch) throw new Error(`publication at ${root}: unknown branch ${branchId}`)
      const built = sceneSource.branchScene(
        branch,
        run.core,
        playMode,
        half,
        lead,
        localeRef.current,
      )
      const index = current.addScene(built.storyBoard, built.template)
      cache.scenes.set(key, index)
      return { index, run }
    },
    [loadRun, root],
  )

  const pushHistory = useCallback((branchId: Sha, playMode: PlayMode, half: CoreHalf) => {
    const id = `${branchId}:${playMode}:${half}:${historyCountRef.current}`
    historyCountRef.current += 1
    const entry: HistoryEntry = { id, label: `${branchId.slice(0, 8)} · ${playMode} · ${half}` }
    setHistory((previous) => [entry, ...previous].slice(0, MAX_HISTORY))
    setActiveHistoryId(id)
    playbackRunIdRef.current = id
    setPanelRun(null)
    setPanelLoading(false)
  }, [])

  const beginAction = useCallback(
    (action: NodeAction, half: CoreHalf) => {
      if (startingRef.current) return
      startingRef.current = true
      const playMode = modeRef.current
      setStatus("playing")
      setRunError(null)
      setTrail((previous) => [...previous, { action: action.action, to: action.to }])
      setNodeId(action.to)
      setLaps(0)
      // The previous branch is still finished until the new scene begins; don't
      // treat that leftover finish as the new branch ending.
      finishedHandledRef.current = true

      void ensureScene(action.branchId, half, playMode, "fade")
        .then(({ index, run }) => {
          const current = playerRef.current
          if (!current) return
          current.setIndex(index)
          current.seek(playMode === "event" ? EVENT_LEAD_TICKS : 0)
          current.play()
          setActiveBranch({ id: action.branchId, half, lead: "fade" })
          setActiveRun(run)
          pushHistory(action.branchId, playMode, half)
        })
        .catch((error: unknown) => {
          setStatus("waiting")
          setRunError(messageOf(error))
        })
        .finally(() => {
          startingRef.current = false
        })
    },
    [ensureScene, pushHistory],
  )

  const beginPickedAction = useEffectEvent((action: NodeAction, half: CoreHalf) => {
    beginAction(action, half)
  })

  const advanceRun = useCallback(async () => {
    const loaded = publicationRef.current
    if (!loaded) return
    const next = policyOf(loaded.manifest, nodeId)

    if (next.kind === "actions") {
      setStatus("waiting")
      return
    }
    if (next.kind === "stop") {
      setStatus("finished")
      return
    }

    const branch = loaded.manifest.branches[next.branchId]
    if (!branch) {
      setStatus("finished")
      setRunError(`publication at ${root}: unknown branch ${next.branchId}`)
      return
    }

    const maxLaps = branch.maxLaps ?? MAX_LAPS
    if (laps + 1 > maxLaps) {
      setStatus("lapLimit")
      playerRef.current?.setIndex(0)
      return
    }

    const playMode = modeRef.current
    // A door branch plays two distinct tracks; keep the half the run entered with.
    const half = activeBranch?.half ?? "lower"
    setLaps(laps + 1)
    setNodeId(next.to)
    try {
      const { index, run } = await ensureScene(next.branchId, half, playMode, "instant")
      const current = playerRef.current
      if (!current) return
      current.setIndex(index, { keepCamera: true })
      current.play()
      setActiveBranch({ id: next.branchId, half, lead: "instant" })
      setActiveRun(run)
      pushHistory(next.branchId, playMode, half)
    } catch (error: unknown) {
      setStatus("finished")
      setRunError(messageOf(error))
    }
  }, [activeBranch, ensureScene, laps, nodeId, pushHistory, root])

  // A branch ends: hand control back to the graph once per finish.
  useEffect(() => {
    if (!snapshot) return
    if (!snapshot.finished) {
      finishedHandledRef.current = false
      return
    }
    if (status !== "playing" || finishedHandledRef.current) return
    finishedHandledRef.current = true
    void advanceRun()
  }, [snapshot, status, advanceRun])

  const reset = useCallback(() => {
    const loaded = publicationRef.current
    setTrail([])
    setLaps(0)
    setStatus("waiting")
    setActiveBranch(null)
    setActiveRun(null)
    setPanelRun(null)
    setPanelLoading(false)
    setActiveHistoryId("")
    playbackRunIdRef.current = ""
    setRunError(null)
    finishedHandledRef.current = false
    startingRef.current = false
    if (loaded) setNodeId(loaded.manifest.defaultRootNodeId)
    playerRef.current?.setIndex(0)
  }, [])

  // Canvas picking, only at a waiting node with declared actions.
  useEffect(() => {
    if (!canvasEl || !player || status !== "waiting" || !policy || policy.kind !== "actions") {
      return
    }
    if (!publication) return
    const actions = policy.actions
    const boundsMin = publication.manifest.bounds.min

    const onClick = (event: MouseEvent): void => {
      const rect = canvasEl.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const hit = pickAction(
        player.getScene(),
        { width: rect.width, height: rect.height },
        event.clientX - rect.left,
        event.clientY - rect.top,
        actions,
        boundsMin,
      )
      if (hit) beginPickedAction(hit.action, hit.half)
    }

    canvasEl.addEventListener("click", onClick)
    return () => canvasEl.removeEventListener("click", onClick)
  }, [canvasEl, player, status, policy, publication])

  const problems = useMemo(
    () => [loadError, runError].filter((entry): entry is string => Boolean(entry)),
    [loadError, runError],
  )

  const hoverFrameRef = useRef<number | null>(null)
  const hoverPendingRef = useRef<readonly Pos[] | null>(null)

  const flushHover = useCallback(() => {
    hoverFrameRef.current = null
    const positions = hoverPendingRef.current
    hoverPendingRef.current = null
    const current = playerRef.current
    const loaded = publicationRef.current
    if (!current || !loaded || !positions) return
    const min = loaded.manifest.bounds.min
    current
      .getScene()
      .outliner.showCluster(
        "input",
        HOVER_SLOT,
        new Selection(
          positions.map(
            (position) =>
              new BlockPos(position[0] - min[0], position[1] - min[1], position[2] - min[2]),
          ),
        ),
      )
    current.invalidate()
  }, [])

  const onHover = useCallback(
    (positions: readonly Pos[]) => {
      hoverPendingRef.current = positions
      if (hoverFrameRef.current === null) {
        hoverFrameRef.current = requestAnimationFrame(flushHover)
      }
    },
    [flushHover],
  )

  useEffect(
    () => () => {
      if (hoverFrameRef.current !== null) cancelAnimationFrame(hoverFrameRef.current)
      hoverFrameRef.current = null
      hoverPendingRef.current = null
    },
    [],
  )

  // Visible steps: the log's own filter state decides which events are steppable.
  const visibleSteps = useMemo(() => {
    if (!activeRun || activeRun.steps.length === 0) return []
    const rows = buildLogRows(activeRun.view, activeRun.steps.length - 1, filter, activeRun.steps)
    const visible = visibleEventIds(rows)
    const entries: { index: number; step: Step }[] = []
    for (let index = 0; index < activeRun.steps.length; index += 1) {
      const step = activeRun.steps[index]
      if (step && stepVisible(step, visible)) entries.push({ index, step })
    }
    return entries
  }, [activeRun, filter])

  const tickStepIndex = useMemo(() => {
    if (!activeRun) return 0
    return stepAtTick(activeRun.steps, tickIndex)
  }, [activeRun, tickIndex])

  const position = mode === "tick" ? tickStepIndex : stepIndex

  const displayedRun = panelRun ?? activeRun
  const displayedPosition = panelRun ? Math.max(panelRun.steps.length - 1, 0) : position

  const currentOrdinal = useMemo(() => {
    let ordinal = 0
    for (let i = 0; i < visibleSteps.length; i += 1) {
      const entry = visibleSteps[i]
      if (entry && entry.index <= stepIndex) ordinal = i
    }
    return ordinal
  }, [visibleSteps, stepIndex])

  const previousVisible = useMemo(() => {
    for (let i = visibleSteps.length - 1; i >= 0; i -= 1) {
      const entry = visibleSteps[i]
      if (entry && entry.index < stepIndex) return entry
    }
    return null
  }, [visibleSteps, stepIndex])

  const nextVisible = useMemo(
    () => visibleSteps.find((entry) => entry.index > stepIndex) ?? null,
    [visibleSteps, stepIndex],
  )

  const seekTick = useCallback(
    (tick: number) => {
      const current = playerRef.current
      if (!current) return
      current.pause()
      current.seek(leadTicks(activeBranch?.lead ?? "fade") + tick)
    },
    [activeBranch],
  )

  const seekStep = useCallback(
    (globalIndex: number) => {
      const current = playerRef.current
      const step = activeRun?.steps[globalIndex]
      if (!current || !step) return
      current.pause()
      // Write `k` sits at scene time `EVENT_LEAD_TICKS + k`; the lead holds the source state.
      current.seek(EVENT_LEAD_TICKS + step.writes)
    },
    [activeRun],
  )

  const playPause = useCallback(() => {
    const current = playerRef.current
    if (!current || !activeRun) return
    if (snapshot?.playing) current.pause()
    else current.play()
  }, [activeRun, snapshot])

  const switchMode = useCallback(
    (next: PlayMode) => {
      if (next === modeRef.current) return
      setMode(next)
      modeRef.current = next
      const current = playerRef.current
      const branch = activeBranch
      if (!current || !branch) return
      current.pause()
      void ensureScene(branch.id, branch.half, next, branch.lead)
        .then(({ index, run }) => {
          const target = playerRef.current
          if (!target) return
          target.setIndex(index, { keepCamera: true })
          // Event scenes start at their source state hold; tick scenes start at the fade.
          target.seek(next === "event" ? EVENT_LEAD_TICKS : 0)
          if (next === "tick") target.play()
          setActiveRun(run)
        })
        .catch((error: unknown) => {
          setRunError(messageOf(error))
        })
    },
    [activeBranch, ensureScene],
  )

  const selectHistory = useCallback(
    (id: string) => {
      setActiveHistoryId(id)
      if (id === playbackRunIdRef.current && activeRun) {
        setPanelRun(null)
        setPanelLoading(false)
        return
      }
      const parts = id.split(":")
      const branchId = parts[0]
      const half = parts[2]
      if (!branchId || (half !== "lower" && half !== "upper")) return
      setPanelLoading(true)
      void loadRun(branchId, half)
        .then((run) => setPanelRun(run))
        .catch((error: unknown) => setRunError(messageOf(error)))
        .finally(() => setPanelLoading(false))
    },
    [activeRun, loadRun],
  )

  const copyLog = useCallback(() => {
    if (!displayedRun) return
    void navigator.clipboard.writeText(copyAsText(displayedRun.view, lang, "tree"))
  }, [displayedRun, lang])

  const statusText = useMemo(() => {
    if (status === "playing") {
      const action = trail[trail.length - 1]?.action
      return action
        ? label("status.running", "Running {action}.", { action })
        : label("status.runningGeneric", "Running the simulation.")
    }
    if (status === "finished") return label("status.finished", "The simulation has finished.")
    if (status === "lapLimit") {
      return label("status.lapLimit", "Stopped after {laps} laps.", { laps })
    }
    if (!policy || policy.kind !== "actions") {
      return label("status.waitingEmpty", "Waiting for the next step.")
    }
    const hints = policy.actions
      .map((action) => {
        const [x, y, z] = action.at
        return `${action.action} @ (${x}, ${y}, ${z})`
      })
      .join(", ")
    return label("status.waiting", "Click a highlighted block: {actions}", { actions: hints })
  }, [status, trail, label, policy, laps])

  const currentStep = activeRun?.steps[stepIndex] ?? null
  const currentBlock = currentStep?.pos
    ? (blockAt.get(currentStep.pos.join()) ?? currentStep.block)
    : (currentStep?.block ?? null)
  const canRender = source !== null && gpuAvailable === true && !deviceLost
  const runLabel = label("controls.run", "Simulation run")
  const canPlay = Boolean(player) && activeRun !== null

  return (
    <div className="my-8 w-full">
      <div className="border-tech-line bg-surface-overlay w-full border">
        <div ref={wrapperRef} className="relative">
          {source && canRender ? (
            <PonderViewer
              source={source}
              onPlayer={handlePlayer}
              externalNavigation
              externalTimeline
            />
          ) : null}
          {source && canRender ? (
            <SimParticleOverlay
              canvas={canvasEl}
              scene={player?.getScene() ?? null}
              core={activeRun?.core ?? null}
              mode={mode}
              position={
                activeRun === null
                  ? -1
                  : mode === "tick"
                    ? tickIndex
                    : (activeRun.steps[stepIndex]?.writes ?? 0)
              }
              boundsMin={publication?.manifest.bounds.min ?? [0, 0, 0]}
            />
          ) : null}
        </div>

        <div className="border-tech-line flex flex-wrap items-center gap-2 border-t px-3 py-2">
          <IconButton
            className="size-7"
            label={
              snapshot?.playing ? label("controls.pause", "Pause") : label("controls.play", "Play")
            }
            onClick={playPause}
            disabled={!canPlay}>
            {snapshot?.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          </IconButton>
          <IconButton
            className="size-7"
            label={label("controls.reset", "Reset")}
            onClick={reset}
            disabled={!player}>
            <RotateCcw aria-hidden />
          </IconButton>
          <fieldset className="m-0 flex min-w-0 items-center border-0 p-0">
            <legend className="sr-only">{label("controls.mode", "Mode")}</legend>
            <button
              type="button"
              aria-pressed={mode === "tick"}
              className="border-tech-line text-tech-main aria-pressed:bg-tech-signal aria-pressed:text-tech-bg border px-2 py-0.5 font-mono text-xs tracking-wider"
              onClick={() => switchMode("tick")}>
              {label("controls.tick", "Tick")}
            </button>
            <button
              type="button"
              aria-pressed={mode === "event"}
              className="border-tech-line text-tech-main aria-pressed:bg-tech-signal aria-pressed:text-tech-bg border border-l-0 px-2 py-0.5 font-mono text-xs tracking-wider"
              onClick={() => switchMode("event")}>
              {label("controls.event", "Event")}
            </button>
          </fieldset>
          {activeRun && mode === "tick" ? (
            <PonderTimeline
              time={tickIndex}
              totalTime={Math.max(activeRun.core.frames.length, 0)}
              keyframes={[]}
              label={runLabel}
              onSeek={seekTick}
            />
          ) : null}
          {activeRun && mode === "event" ? (
            <PonderTimeline
              time={currentOrdinal}
              totalTime={Math.max(visibleSteps.length - 1, 0)}
              keyframes={[]}
              label={runLabel}
              onSeek={(ordinal) => {
                const entry = visibleSteps[ordinal]
                if (entry) seekStep(entry.index)
              }}
            />
          ) : null}
          <span className="text-tech-main/70 shrink-0 font-mono text-xs tabular-nums">
            {mode === "tick"
              ? `${tickIndex} / ${activeRun?.core.frames.length ?? 0}`
              : `${currentOrdinal + 1} / ${Math.max(visibleSteps.length, 1)}`}
          </span>
        </div>

        {status === "waiting" ? (
          <div className="border-tech-line flex flex-wrap items-center gap-2 border-t px-3 py-2">
            <span className="text-tech-main text-xs">{statusText}</span>
            {policy?.kind === "actions"
              ? policy.actions.map((action) => (
                  <button
                    key={action.action}
                    type="button"
                    className="border-tech-line text-tech-main hover:bg-surface-overlay border px-2 py-0.5 font-mono text-xs"
                    onClick={() => beginAction(action, action.half ?? "lower")}>
                    {action.action}
                  </button>
                ))
              : null}
          </div>
        ) : (
          <div className="border-tech-line border-t px-3 py-2">
            <span className="text-tech-main text-xs">{statusText}</span>
          </div>
        )}

        {problems.map((problem) => (
          <p
            key={problem}
            className="border-tech-line text-tech-main/70 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
            {problem}
          </p>
        ))}

        {mode === "event" ? (
          <div className="border-tech-line flex flex-wrap items-center gap-2 border-t px-3 py-2">
            <IconButton
              className="size-7"
              label={label("event.previous", "Previous event")}
              onClick={() => previousVisible && seekStep(previousVisible.index)}
              disabled={!previousVisible}>
              <ChevronLeft aria-hidden />
            </IconButton>
            <IconButton
              className="size-7"
              label={label("event.next", "Next event")}
              onClick={() => nextVisible && seekStep(nextVisible.index)}
              disabled={!nextVisible}>
              <ChevronRight aria-hidden />
            </IconButton>
            <span className="text-tech-main min-w-0 flex-1 truncate font-mono text-xs">
              {currentStep
                ? [
                    currentStep.tick,
                    label(`event.kind.${currentStep.kind}`, currentStep.kind),
                    currentBlock ?? label("event.noBlock", "no block"),
                    currentStep.pos ? `@(${currentStep.pos.join(", ")})` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : label("event.empty", "No event selected")}
            </span>
          </div>
        ) : null}
      </div>

      {gpuAvailable === false || deviceLost ? (
        <p className="text-tech-main/70 mt-2 text-xs">
          {deviceLost
            ? label("notice.deviceLost", "The GPU device was lost; showing the run log instead.")
            : label("notice.noWebGpu", "WebGPU is unavailable; showing the run log instead.")}
        </p>
      ) : null}

      <SimLogPanel
        frames={displayedRun?.view ?? null}
        steps={displayedRun?.steps ?? null}
        stepIndex={displayedPosition}
        filter={filter}
        onFilterChange={setFilter}
        onHover={onHover}
        onCopy={copyLog}
        history={history}
        activeHistoryId={activeHistoryId}
        onSelectHistory={selectHistory}
        loading={panelLoading}
        lang={lang}
      />
    </div>
  )
}

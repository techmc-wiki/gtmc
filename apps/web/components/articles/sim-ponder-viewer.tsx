"use client"

import {
  type CoreHalf,
  eventFrames,
  LEAD_TICKS,
  loadBranchCore,
  loadBranchSteps,
  loadBranchView,
  loadSimPublication,
  type PlayMode,
  type SimPublication,
} from "@gtmc/microtiming/ponder"
import type { Core, Pos, Sha, Step, TraceViewFrame } from "@gtmc/microtiming/wire"
import { BlockPos, IDENTITY_VIEW, Selection } from "@gtmc/ponder"
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import { IconButton } from "@/components/ui/icon-button"
import { cn } from "@/lib/cn"
import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import {
  pickChoice,
  policyOf,
  type NodeAction,
  type NodePolicy,
  type RandomTickOffer,
} from "@/lib/ponder/sim/graph"
import { buildHints, type Hint, type HintKind, hintVisible } from "@/lib/ponder/sim/hints"
import {
  copyAsText,
  DEFAULT_LOG_FILTER,
  type LogFilter,
  visibleStepIndices,
} from "@/lib/ponder/sim/log"
import { pickAction } from "@/lib/ponder/sim/pick"
import { type SimSceneSource, simSceneSource } from "@/lib/ponder/sim/source"
import { type Stage, STAGE_OF_PHASE } from "@/lib/ponder/sim/stages"

import { PonderTimeline } from "./ponder-timeline"
import PonderViewer from "./ponder-viewer"
import { SimActionHints } from "./sim-action-hints"
import { SimEventHints } from "./sim-event-hints"
import { SimLogPanel } from "./sim-log-panel"
import { SimParticleOverlay } from "./sim-particle-overlay"
import { SimTickBanner } from "./sim-tick-banner"
import { SimViewControls } from "./sim-view-controls"

export interface SimPonderViewerProps {
  /** Publication base URL, for example `/sim/<sha256>`. */
  root: string
  /** SHA-256 of the publication's manifest object, printed by the microtiming CLI. */
  manifest: Sha
}

type Status = "waiting" | "playing" | "finished"

/** One fetched run: its core, its ordered steps, and its typed trace view. */
interface RunData {
  readonly branchId: Sha
  readonly half: CoreHalf
  readonly core: Core
  readonly steps: Step[]
  readonly view: TraceViewFrame[]
}

/** The run of the scene on screen, with the filter its event pacing was built for. */
interface ActiveRun extends RunData {
  readonly filter: LogFilter
  /** `eventFrames` of the scene: event mode dwells only on steps the filter shows. */
  readonly frames: readonly number[]
}

function langOf(locale: string): "zh" | "en" {
  return locale === "zh" ? "zh" : "en"
}

interface ActiveBranch {
  readonly id: Sha
  readonly half: CoreHalf
}

interface TrailLabel {
  readonly key: string
  readonly fallback: string
}

const AUTO_EDGE: TrailLabel = { key: "route.auto", fallback: "auto" }
const RANDOM_EDGE: TrailLabel = { key: "route.random", fallback: "random" }
const RANDOM_TICK_EDGE: TrailLabel = { key: "route.randomTicks", fallback: "random tick" }

interface TrailEntry {
  readonly label: string | TrailLabel
  readonly to: Sha
  readonly branchId: Sha
  readonly action: string | null
}

interface BranchTarget {
  readonly branchId: Sha
  readonly to: Sha
}

type BeginAction = (
  branch: BranchTarget,
  label: TrailEntry["label"],
  half: CoreHalf,
  action?: string | null,
) => void

interface HistoryEntry {
  readonly id: string
  readonly label: string
}

const NO_SUBSCRIBE = () => () => {}
const NULL_SNAPSHOT = () => null
const MAX_CACHED_RUNS = 8
const MAX_HISTORY = 64
const NO_FRAMES: readonly number[] = []
const ZERO_MIN: Pos = [0, 0, 0]
const HOVER_SLOT = "log-hover"

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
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

/** Last effective step whose event frame is at or before `time`; `-1` before the first. */
function lastEffectiveAt(
  effective: readonly number[],
  frames: readonly number[],
  time: number,
): number {
  let low = 0
  let high = effective.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (frames[effective[middle]!]! <= time) low = middle + 1
    else high = middle
  }
  return low === 0 ? -1 : effective[low - 1]!
}

function usePlayerSnapshot(player: PonderPlayer | null): PonderPlayerSnapshot | null {
  return useSyncExternalStore(
    player ? player.subscribe : NO_SUBSCRIBE,
    player ? player.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  )
}

/** Element fullscreen is a client capability; the server snapshot below is the fallback. */
const FULLSCREEN_SUPPORTED = (): boolean =>
  typeof document !== "undefined" && document.fullscreenEnabled
const FULLSCREEN_SERVER = () => false

/** Element fullscreen for `element`; null where the browser has none (iPhone Safari). */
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
export default function SimPonderViewer({ root, manifest }: SimPonderViewerProps) {
  // A different publication is a fresh session; remount so no stale run state leaks.
  return <SimulationSession key={`${root}/${manifest}`} root={root} manifest={manifest} />
}

interface PlaybackState {
  nodeId: string
  setNodeId: Dispatch<SetStateAction<string>>
  status: Status
  setStatus: Dispatch<SetStateAction<Status>>
  mode: PlayMode
  setMode: Dispatch<SetStateAction<PlayMode>>
  activeBranch: ActiveBranch | null
  setActiveBranch: Dispatch<SetStateAction<ActiveBranch | null>>
  activeRun: ActiveRun | null
  setActiveRun: Dispatch<SetStateAction<ActiveRun | null>>
  trail: TrailEntry[]
  setTrail: Dispatch<SetStateAction<TrailEntry[]>>
  filter: LogFilter
  setFilter: Dispatch<SetStateAction<LogFilter>>
  panelRun: RunData | null
  setPanelRun: Dispatch<SetStateAction<RunData | null>>
  panelLoading: boolean
  setPanelLoading: Dispatch<SetStateAction<boolean>>
  runError: string | null
  setRunError: Dispatch<SetStateAction<string | null>>
  modeRef: RefObject<PlayMode>
  filterRef: RefObject<LogFilter>
  finishedHandledRef: RefObject<boolean>
  startingRef: RefObject<boolean>
}

function useSimPublication(root: string, manifest: Sha) {
  const [publication, setPublication] = useState<SimPublication | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const publicationRef = useRef<SimPublication | null>(null)
  const runsRef = useRef(new Map<string, RunData>())
  const inflightRef = useRef(new Map<string, Promise<RunData>>())

  useEffect(() => {
    let cancelled = false
    void loadSimPublication(root, manifest)
      .then((loaded) => {
        if (cancelled) return
        publicationRef.current = loaded
        setPublication(loaded)
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error))
      })

    return () => {
      cancelled = true
    }
  }, [root, manifest, publicationRef, setPublication, setLoadError])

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
    [root, publicationRef, runsRef, inflightRef],
  )

  return { publication, loadError, publicationRef, loadRun }
}

function useSceneLoader(
  root: string,
  publication: SimPublication | null,
  publicationRef: RefObject<SimPublication | null>,
  localeRef: RefObject<string>,
  filterRef: RefObject<LogFilter>,
  loadRun: (branchId: Sha, half: CoreHalf) => Promise<RunData>,
) {
  const [player, setPlayer] = useState<PonderPlayer | null>(null)
  const playerRef = useRef<PonderPlayer | null>(null)
  const sceneCacheRef = useRef<{ player: PonderPlayer; scenes: Map<string, number> } | null>(null)
  const source = useMemo(() => (publication ? simSceneSource(publication) : null), [publication])
  const sourceRef = useRef<SimSceneSource | null>(null)

  useEffect(() => {
    sourceRef.current = source
  }, [source])

  const handlePlayer = useCallback(
    (next: PonderPlayer | null) => {
      playerRef.current = next
      if (sceneCacheRef.current && sceneCacheRef.current.player !== next) {
        sceneCacheRef.current = null
      }
      setPlayer(next)
    },
    [playerRef, sceneCacheRef, setPlayer],
  )

  const ensureScene = useCallback(
    async (
      branchId: Sha,
      half: CoreHalf,
      playMode: PlayMode,
    ): Promise<{ index: number; run: ActiveRun }> => {
      const current = playerRef.current
      const sceneSource = sourceRef.current
      const loaded = publicationRef.current
      if (!current || !sceneSource || !loaded) {
        throw new Error(`publication at ${root}: viewer is not ready`)
      }

      const run = await loadRun(branchId, half)
      const filter = filterRef.current
      const paced = visibleStepIndices(run.view, run.steps, filter, langOf(localeRef.current))
      const active: ActiveRun = { ...run, filter, frames: eventFrames(run.steps, paced) }
      let cache = sceneCacheRef.current
      if (!cache || cache.player !== current) {
        cache = { player: current, scenes: new Map() }
        sceneCacheRef.current = cache
      }

      // Event pacing follows the filter; tick scenes do not depend on it.
      const key = `${branchId}:${playMode}:${half}${playMode === "event" ? `:${JSON.stringify(filter)}` : ""}`
      const existing = cache.scenes.get(key)
      if (existing !== undefined) return { index: existing, run: active }

      const branch = loaded.manifest.branches[branchId]
      if (!branch) throw new Error(`publication at ${root}: unknown branch ${branchId}`)
      const built = sceneSource.branchScene(
        branch,
        run.core,
        run.steps,
        playMode,
        half,
        localeRef.current,
        paced,
      )
      const index = current.addScene(built.storyBoard, built.template)
      cache.scenes.set(key, index)
      return { index, run: active }
    },
    [loadRun, root, localeRef, filterRef, publicationRef, sceneCacheRef, sourceRef, playerRef],
  )

  return { player, playerRef, source, handlePlayer, ensureScene }
}

function usePlaybackState(): PlaybackState {
  const [nodeId, setNodeId] = useState("")
  const [status, setStatus] = useState<Status>("waiting")
  const [mode, setMode] = useState<PlayMode>("tick")
  const [activeBranch, setActiveBranch] = useState<ActiveBranch | null>(null)
  const [activeRun, setActiveRun] = useState<ActiveRun | null>(null)
  const [trail, setTrail] = useState<TrailEntry[]>([])
  const [filter, setFilter] = useState<LogFilter>(DEFAULT_LOG_FILTER)
  const [panelRun, setPanelRun] = useState<RunData | null>(null)
  const [panelLoading, setPanelLoading] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const modeRef = useRef<PlayMode>(mode)
  const filterRef = useRef<LogFilter>(filter)
  const finishedHandledRef = useRef(false)
  const startingRef = useRef(false)

  useEffect(() => {
    modeRef.current = mode
  }, [mode, modeRef])
  useEffect(() => {
    filterRef.current = filter
  }, [filter, filterRef])

  return {
    nodeId,
    setNodeId,
    status,
    setStatus,
    mode,
    setMode,
    activeBranch,
    setActiveBranch,
    activeRun,
    setActiveRun,
    trail,
    setTrail,
    filter,
    setFilter,
    panelRun,
    setPanelRun,
    panelLoading,
    setPanelLoading,
    runError,
    setRunError,
    modeRef,
    filterRef,
    finishedHandledRef,
    startingRef,
  }
}

function usePlaybackHistory(
  activeRun: RunData | null,
  loadRun: (branchId: Sha, half: CoreHalf) => Promise<RunData>,
  setPanelRun: (run: RunData | null) => void,
  setPanelLoading: (loading: boolean) => void,
  setRunError: (error: string | null) => void,
) {
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [activeHistoryId, setActiveHistoryId] = useState("")
  const playbackRunIdRef = useRef("")
  const historyCountRef = useRef(0)

  const pushHistory = useCallback(
    (branchId: Sha, playMode: PlayMode, half: CoreHalf, label: string) => {
      const id = `${branchId}:${playMode}:${half}:${historyCountRef.current}`
      historyCountRef.current += 1
      const entry: HistoryEntry = { id, label: `${label} ${playMode}` }
      setHistory((previous) => [entry, ...previous].slice(0, MAX_HISTORY))
      setActiveHistoryId(id)
      playbackRunIdRef.current = id
      setPanelRun(null)
      setPanelLoading(false)
    },
    [
      setHistory,
      setActiveHistoryId,
      playbackRunIdRef,
      historyCountRef,
      setPanelRun,
      setPanelLoading,
    ],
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
    [
      activeRun,
      loadRun,
      setActiveHistoryId,
      playbackRunIdRef,
      setPanelRun,
      setPanelLoading,
      setRunError,
    ],
  )

  return { history, activeHistoryId, pushHistory, selectHistory }
}

function usePlaybackTransitions(input: {
  publicationRef: RefObject<SimPublication | null>
  playerRef: RefObject<PonderPlayer | null>
  ensureScene: (
    branchId: Sha,
    half: CoreHalf,
    playMode: PlayMode,
  ) => Promise<{ index: number; run: ActiveRun }>
  snapshot: PonderPlayerSnapshot | null
  state: PlaybackState
  pushHistory: (branchId: Sha, playMode: PlayMode, half: CoreHalf, label: string) => void
}) {
  const { publicationRef, playerRef, ensureScene, snapshot, state, pushHistory } = input
  const t = useTranslations("ponderPlayback")
  const edgeText = useCallback(
    (value: TrailEntry["label"]): string => {
      if (typeof value === "string") return value
      return t.has(value.key) ? t(value.key) : value.fallback
    },
    [t],
  )
  const {
    activeBranch,
    nodeId,
    status,
    setStatus,
    setRunError,
    setTrail,
    setNodeId,
    setActiveBranch,
    setActiveRun,
    modeRef,
    finishedHandledRef,
    startingRef,
  } = state

  const beginAction = useCallback<BeginAction>(
    ({ branchId, to }, label, half, action = null) => {
      if (startingRef.current) return
      startingRef.current = true
      const playMode = modeRef.current
      setStatus("playing")
      setRunError(null)
      setTrail((previous) => [...previous, { label, to, branchId, action }])
      setNodeId(to)
      // The previous branch is still finished until the new scene begins; don't
      // treat that leftover finish as the new branch ending.
      finishedHandledRef.current = true

      void ensureScene(branchId, half, playMode)
        .then(({ index, run }) => {
          const current = playerRef.current
          if (!current) return
          // The run continues the shown picture and the reader's camera.
          current.setIndex(index, { keepCamera: true })
          current.seek(LEAD_TICKS)
          current.play()
          setActiveBranch({ id: branchId, half })
          setActiveRun(run)
          pushHistory(branchId, playMode, half, edgeText(label))
        })
        .catch((error: unknown) => {
          setStatus("waiting")
          setRunError(messageOf(error))
        })
        .finally(() => {
          startingRef.current = false
        })
    },
    [
      ensureScene,
      pushHistory,
      edgeText,
      modeRef,
      finishedHandledRef,
      startingRef,
      playerRef,
      setStatus,
      setRunError,
      setTrail,
      setNodeId,
      setActiveBranch,
      setActiveRun,
    ],
  )

  const advanceRun = useCallback(async () => {
    const loaded = publicationRef.current
    if (!loaded) return
    const policy = policyOf(loaded.manifest, nodeId)
    let next: BranchTarget
    let trailLabel: TrailEntry["label"]
    switch (policy.kind) {
      case "next":
        next = policy
        trailLabel = AUTO_EDGE
        break
      case "random": {
        const choice = pickChoice(policy.choices, Math.random())
        next = choice
        trailLabel = RANDOM_EDGE
        break
      }
      case "actions":
        setStatus("waiting")
        return
      case "stop":
        setStatus("finished")
        return
      default: {
        const unexpected: never = policy
        throw new Error(`Unexpected node policy: ${unexpected}`)
      }
    }

    setTrail((previous) => [
      ...previous,
      { label: trailLabel, to: next.to, branchId: next.branchId, action: null },
    ])

    const playMode = modeRef.current
    // A door branch plays two distinct tracks; keep the half the run entered with.
    const half = activeBranch?.half ?? "lower"
    setNodeId(next.to)
    try {
      const { index, run } = await ensureScene(next.branchId, half, playMode)
      const current = playerRef.current
      if (!current) return
      current.setIndex(index, { keepCamera: true })
      current.seek(LEAD_TICKS)
      current.play()
      setActiveBranch({ id: next.branchId, half })
      setActiveRun(run)
      pushHistory(next.branchId, playMode, half, edgeText(trailLabel))
    } catch (error: unknown) {
      setStatus("finished")
      setRunError(messageOf(error))
    }
  }, [
    activeBranch,
    ensureScene,
    nodeId,
    pushHistory,
    edgeText,
    publicationRef,
    playerRef,
    modeRef,
    setStatus,
    setRunError,
    setTrail,
    setNodeId,
    setActiveBranch,
    setActiveRun,
  ])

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
  }, [snapshot, status, advanceRun, finishedHandledRef])

  return { beginAction }
}

function usePlaybackTransport(input: {
  publicationRef: RefObject<SimPublication | null>
  playerRef: RefObject<PonderPlayer | null>
  ensureScene: (
    branchId: Sha,
    half: CoreHalf,
    playMode: PlayMode,
  ) => Promise<{ index: number; run: ActiveRun }>
  snapshot: PonderPlayerSnapshot | null
  state: PlaybackState
}) {
  const { publicationRef, playerRef, ensureScene, snapshot, state } = input
  const {
    activeBranch,
    activeRun,
    setStatus,
    setMode,
    setActiveBranch,
    setActiveRun,
    setTrail,
    setNodeId,
    setPanelRun,
    setPanelLoading,
    setRunError,
    modeRef,
    finishedHandledRef,
    startingRef,
  } = state

  const reset = useCallback(() => {
    const loaded = publicationRef.current
    setTrail([])
    setStatus("waiting")
    setActiveBranch(null)
    setActiveRun(null)
    // The finished run stays in the log, read-only, until the next run starts.
    setPanelRun(activeRun)
    setPanelLoading(false)
    setRunError(null)
    finishedHandledRef.current = false
    startingRef.current = false
    if (loaded) setNodeId(loaded.manifest.defaultRootNodeId)
    const current = playerRef.current
    if (!current) return
    current.setIndex(0)
    current.seek(LEAD_TICKS)
  }, [
    publicationRef,
    playerRef,
    activeRun,
    setTrail,
    setStatus,
    setActiveBranch,
    setActiveRun,
    setPanelRun,
    setPanelLoading,
    setRunError,
    finishedHandledRef,
    startingRef,
    setNodeId,
  ])

  const playPause = useCallback(() => {
    const current = playerRef.current
    if (!current || !activeRun) return
    if (snapshot?.playing) current.pause()
    else current.play()
  }, [activeRun, snapshot, playerRef])

  const switchMode = useCallback(
    (next: PlayMode) => {
      if (next === modeRef.current) return
      setMode(next)
      modeRef.current = next
      const current = playerRef.current
      const branch = activeBranch
      if (!current || !branch) return
      current.pause()
      void ensureScene(branch.id, branch.half, next)
        .then(({ index, run }) => {
          const target = playerRef.current
          if (!target) return
          target.setIndex(index, { keepCamera: true })
          target.seek(LEAD_TICKS)
          // Event scenes hold their source state; tick scenes keep playing.
          if (next === "tick") target.play()
          setActiveRun(run)
        })
        .catch((error: unknown) => {
          setRunError(messageOf(error))
        })
    },
    [activeBranch, ensureScene, modeRef, playerRef, setMode, setActiveRun, setRunError],
  )

  return { reset, playPause, switchMode }
}

interface PinnedStep {
  readonly run: RunData
  readonly step: number
  readonly time: number
}

/**
 * The scene clock: which tick and which step the player's time lands on, and
 * where the shown frame starts. Seeking can pin an ineffective step.
 */
function useTimelineCursor(
  snapshot: PonderPlayerSnapshot | null,
  mode: PlayMode,
  activeRun: ActiveRun | null,
) {
  const playTime = snapshot ? Math.max(0, Math.round(snapshot.time)) : 0
  const tickIndex = useMemo(
    () =>
      activeRun ? Math.min(Math.max(playTime - LEAD_TICKS, 0), activeRun.core.frames.length) : 0,
    [activeRun, playTime],
  )
  const tickStepIndex = useMemo(() => {
    if (!activeRun) return -1
    return stepAtTick(activeRun.steps, tickIndex)
  }, [activeRun, tickIndex])
  const frames = activeRun?.frames ?? NO_FRAMES
  // Effective steps in scene order, with strictly increasing frames.
  const effective = useMemo(
    () =>
      activeRun ? activeRun.steps.flatMap((step, index) => (step.effective ? [index] : [])) : [],
    [activeRun],
  )
  // An ineffective step has no scene tick of its own; seeking to one pins it on
  // its shared tick until playback moves on.
  const [pinned, setPinned] = useState<PinnedStep | null>(null)
  const eventStep = useMemo(() => {
    if (pinned && pinned.run === activeRun && pinned.time === playTime) return pinned.step
    return lastEffectiveAt(effective, frames, playTime)
  }, [pinned, activeRun, playTime, effective, frames])
  const stepIndex = mode === "event" && activeRun ? eventStep : tickStepIndex
  // First step the current frame shows: the step itself in event mode, the tick's first in tick mode.
  const frameStart = useMemo(
    () =>
      activeRun && mode === "tick" ? stepAtTick(activeRun.steps, tickIndex - 1) + 1 : stepIndex,
    [activeRun, mode, tickIndex, stepIndex],
  )

  return { playTime, tickIndex, stepIndex, frameStart, frames, setPinned }
}

/** Visible steps: the log's own filter state decides which events are steppable. */
function useVisibleSteps(
  activeRun: ActiveRun | null,
  filter: LogFilter,
  lang: "zh" | "en",
  stepIndex: number,
) {
  const visibleSteps = useMemo(() => {
    if (!activeRun || activeRun.steps.length === 0) return []
    const visible = visibleStepIndices(activeRun.view, activeRun.steps, filter, lang)
    const entries: { index: number; step: Step }[] = []
    for (const [index, step] of activeRun.steps.entries()) {
      if (visible.has(index)) entries.push({ index, step })
    }
    return entries
  }, [activeRun, filter, lang])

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

  return { visibleSteps, currentOrdinal, previousVisible, nextVisible }
}

function usePlaybackTimeline(
  snapshot: PonderPlayerSnapshot | null,
  mode: PlayMode,
  activeRun: ActiveRun | null,
  panelRun: RunData | null,
  filter: LogFilter,
  lang: "zh" | "en",
  playerRef: RefObject<PonderPlayer | null>,
  blockAt: Map<string, string>,
) {
  const cursor = useTimelineCursor(snapshot, mode, activeRun)
  const { tickIndex, stepIndex, frames, setPinned } = cursor
  const visible = useVisibleSteps(activeRun, filter, lang, stepIndex)
  const displayedRun = panelRun ?? activeRun
  const displayedPosition = panelRun ? Math.max(panelRun.steps.length - 1, 0) : stepIndex

  const seekTick = useCallback(
    (tick: number) => {
      const current = playerRef.current
      if (!current) return
      current.pause()
      current.seek(LEAD_TICKS + tick)
    },
    [playerRef],
  )

  const seekStep = useCallback(
    (globalIndex: number) => {
      const current = playerRef.current
      const time = frames[globalIndex]
      if (!current || !activeRun || time === undefined) return
      current.pause()
      current.seek(time)
      setPinned({ run: activeRun, step: globalIndex, time })
    },
    [activeRun, frames, playerRef, setPinned],
  )

  const currentStep = activeRun?.steps[stepIndex] ?? null
  const currentBlock = currentStep?.pos
    ? (blockAt.get(currentStep.pos.join()) ?? currentStep.block)
    : (currentStep?.block ?? null)

  return {
    tickIndex,
    stepIndex,
    frameStart: cursor.frameStart,
    visibleSteps: visible.visibleSteps,
    displayedRun,
    displayedPosition,
    currentOrdinal: visible.currentOrdinal,
    previousVisible: visible.previousVisible,
    nextVisible: visible.nextVisible,
    seekTick,
    seekStep,
    currentStep,
    currentBlock,
  }
}

function useCanvasActions(
  canvasEl: HTMLCanvasElement | null,
  player: PonderPlayer | null,
  status: Status,
  policy: NodePolicy | null,
  publication: SimPublication | null,
  beginAction: BeginAction,
  playerRef: RefObject<PonderPlayer | null>,
  publicationRef: RefObject<SimPublication | null>,
) {
  const beginPickedAction = useEffectEvent((action: NodeAction, half: CoreHalf) => {
    beginAction(action, action.action, half, action.action)
  })

  // Canvas picking, only at a waiting node with declared actions.
  useEffect(() => {
    if (!canvasEl || !player || status !== "waiting" || !policy || policy.kind !== "actions") {
      return
    }
    if (!publication) return
    const actions = policy.actions
    const boundsMin = publication.manifest.bounds.min

    const hitAt = (event: MouseEvent) => {
      const rect = canvasEl.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      return pickAction(
        player.getScene(),
        { width: rect.width, height: rect.height },
        event.clientX - rect.left,
        event.clientY - rect.top,
        actions,
        boundsMin,
        player.getSnapshot().view,
      )
    }
    const onClick = (event: MouseEvent): void => {
      const hit = hitAt(event)
      if (hit) beginPickedAction(hit.action, hit.half)
    }
    // Only a resting mouse or pen gets the hand; a drag keeps the default cursor.
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType === "touch" || event.buttons !== 0) return
      canvasEl.style.cursor = hitAt(event) ? "pointer" : ""
    }

    canvasEl.addEventListener("click", onClick)
    canvasEl.addEventListener("pointermove", onMove)
    return () => {
      canvasEl.removeEventListener("click", onClick)
      canvasEl.removeEventListener("pointermove", onMove)
      canvasEl.style.cursor = ""
    }
  }, [canvasEl, player, status, policy, publication])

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
  }, [hoverFrameRef, hoverPendingRef, playerRef, publicationRef])

  const onHover = useCallback(
    (positions: readonly Pos[]) => {
      hoverPendingRef.current = positions
      if (hoverFrameRef.current === null) {
        hoverFrameRef.current = requestAnimationFrame(flushHover)
      }
    },
    [hoverFrameRef, hoverPendingRef, flushHover],
  )

  useEffect(
    () => () => {
      if (hoverFrameRef.current !== null) cancelAnimationFrame(hoverFrameRef.current)
      hoverFrameRef.current = null
      hoverPendingRef.current = null
    },
    [hoverFrameRef, hoverPendingRef],
  )

  return onHover
}

interface NavState {
  tick: number
  tickLabel: string
  position: string
  stageText: string | null
  onPrevious: (() => void) | null
  onNext: (() => void) | null
  previousLabel: string
  nextLabel: string
}

function useSimulationSession(root: string, manifest: Sha) {
  const t = useTranslations("ponderPlayback")
  const locale = useLocale()
  const lang = langOf(locale)
  const label = useCallback(
    (key: string, fallback: string, values?: Record<string, string | number>): string => {
      // `t` reports a missing key through next-intl's console error before returning; ask first.
      if (t.has(key)) return values ? t(key, values) : t(key)
      if (!values) return fallback
      return fallback.replaceAll(/\{(\w+)\}/g, (match, name: string) =>
        name in values ? String(values[name]) : match,
      )
    },
    [t],
  )

  const localeRef = useRef(locale)
  useEffect(() => {
    localeRef.current = locale
  }, [locale, localeRef])

  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const canvasEl = useWrapperCanvas(wrapperRef)
  const gpuAvailable = useSyncExternalStore(NO_SUBSCRIBE, gpuSnapshot, GPU_SERVER_SNAPSHOT)

  const publication = useSimPublication(root, manifest)
  const state = usePlaybackState()
  const scene = useSceneLoader(
    root,
    publication.publication,
    publication.publicationRef,
    localeRef,
    state.filterRef,
    publication.loadRun,
  )
  const { setNodeId } = state
  const snapshot = usePlayerSnapshot(scene.player)
  const deviceLost = snapshot?.status === "device-lost"

  useEffect(() => {
    if (publication.publication) setNodeId(publication.publication.manifest.defaultRootNodeId)
  }, [publication.publication, setNodeId])

  const policy = useMemo(() => {
    if (!publication.publication || !state.nodeId) return null
    try {
      return policyOf(publication.publication.manifest, state.nodeId)
    } catch {
      return null
    }
  }, [publication.publication, state.nodeId])

  const blockAt = useMemo(() => {
    const map = new Map<string, string>()
    if (!publication.publication) return map
    for (const [id, positions] of Object.entries(publication.publication.manifest.blockIndexes)) {
      for (const position of positions) map.set(position.join(), id)
    }
    return map
  }, [publication.publication])

  const runHints = useMemo(
    () => (state.activeRun ? buildHints(state.activeRun.view, state.activeRun.steps) : null),
    [state.activeRun],
  )
  const visibleHints = useMemo(
    () => runHints?.filter((hint) => hintVisible(hint, state.filter)) ?? null,
    [runHints, state.filter],
  )
  const hintLabels = useMemo(
    (): Record<HintKind, string> => ({
      tileTickAdd: label("hints.tileTickAdd", "Add scheduled tick"),
      tileTickRun: label("hints.tileTickRun", "Run scheduled tick"),
      blockEventAdd: label("hints.blockEventAdd", "Add block event"),
      blockEventRun: label("hints.blockEventRun", "Run block event"),
      nc: label("hints.nc", "NC update"),
      pp: label("hints.pp", "PP update"),
      write: label("hints.write", "State change"),
    }),
    [label],
  )
  const stageLabels = useMemo(
    (): Record<Stage, string> => ({
      input: label("stage.input", "Input"),
      tileTicks: label("stage.tileTicks", "Scheduled ticks"),
      randomTicks: label("stage.randomTicks", "Random ticks"),
      blockEvents: label("stage.blockEvents", "Block events"),
      entities: label("stage.entities", "Entities"),
      blockEntities: label("stage.blockEntities", "Block entities"),
    }),
    [label],
  )

  const history = usePlaybackHistory(
    state.activeRun,
    publication.loadRun,
    state.setPanelRun,
    state.setPanelLoading,
    state.setRunError,
  )
  const transitions = usePlaybackTransitions({
    publicationRef: publication.publicationRef,
    playerRef: scene.playerRef,
    ensureScene: scene.ensureScene,
    snapshot,
    state,
    pushHistory: history.pushHistory,
  })
  const transport = usePlaybackTransport({
    publicationRef: publication.publicationRef,
    playerRef: scene.playerRef,
    ensureScene: scene.ensureScene,
    snapshot,
    state,
  })
  const timeline = usePlaybackTimeline(
    snapshot,
    state.mode,
    state.activeRun,
    state.panelRun,
    state.filter,
    lang,
    scene.playerRef,
    blockAt,
  )
  const {
    tickIndex,
    currentStep,
    currentBlock,
    currentOrdinal,
    visibleSteps,
    previousVisible,
    nextVisible,
    seekTick,
    seekStep,
  } = timeline

  // Event pacing is part of the scene; rebuild it for a new filter and stay on the current step.
  const refilter = useEffectEvent((filter: LogFilter) => {
    const run = state.activeRun
    const branch = state.activeBranch
    if (!run || !branch || state.mode !== "event" || run.filter === filter) return
    const step = timeline.stepIndex
    const playing = snapshot?.playing ?? false
    void scene
      .ensureScene(branch.id, branch.half, "event")
      .then(({ index, run: next }) => {
        const current = scene.playerRef.current
        if (!current) return
        current.setIndex(index, { keepCamera: true })
        current.seek(next.frames[step] ?? LEAD_TICKS)
        if (playing) current.play()
        state.setActiveRun(next)
      })
      .catch((error: unknown) => state.setRunError(messageOf(error)))
  })
  useEffect(() => refilter(state.filter), [state.filter])
  const nav = useMemo((): NavState | null => {
    const run = state.activeRun
    if (!run) return null
    if (state.mode === "tick") {
      const total = run.core.frames.length
      return {
        tick: tickIndex,
        tickLabel: label("stage.tick", "Tick {tick}", { tick: tickIndex }),
        position: `${tickIndex} / ${total}`,
        stageText: null,
        onPrevious: tickIndex > 0 ? () => seekTick(tickIndex - 1) : null,
        onNext: tickIndex < total ? () => seekTick(tickIndex + 1) : null,
        previousLabel: label("stage.previousTick", "Previous tick"),
        nextLabel: label("stage.nextTick", "Next tick"),
      }
    }
    const tick = currentStep?.tick ?? 0
    const stage = currentStep ? STAGE_OF_PHASE[currentStep.phase] : null
    return {
      tick,
      tickLabel: label("stage.tick", "Tick {tick}", { tick }),
      position: `${currentOrdinal + 1} / ${Math.max(visibleSteps.length, 1)}`,
      stageText: stage ? stageLabels[stage] : null,
      onPrevious: previousVisible ? () => seekStep(previousVisible.index) : null,
      onNext: nextVisible ? () => seekStep(nextVisible.index) : null,
      previousLabel: label("event.previous", "Previous event"),
      nextLabel: label("event.next", "Next event"),
    }
  }, [
    state.activeRun,
    state.mode,
    tickIndex,
    currentStep,
    currentOrdinal,
    visibleSteps,
    previousVisible,
    nextVisible,
    seekTick,
    seekStep,
    label,
    stageLabels,
  ])

  const onHover = useCanvasActions(
    canvasEl,
    scene.player,
    state.status,
    policy,
    publication.publication,
    transitions.beginAction,
    scene.playerRef,
    publication.publicationRef,
  )

  const problems = useMemo(
    () =>
      [publication.loadError, state.runError].filter((entry): entry is string => Boolean(entry)),
    [publication.loadError, state.runError],
  )

  const traceLabel = useMemo(() => {
    const selected = history.history.find((run) => run.id === history.activeHistoryId)
    if (selected) return selected.label
    const last = state.trail.at(-1)
    if (!last) return null
    return typeof last.label === "string" ? last.label : label(last.label.key, last.label.fallback)
  }, [history.history, history.activeHistoryId, state.trail, label])

  const actionHint = useMemo(
    () => (state.status === "waiting" && policy?.kind === "actions" ? policy.actions : null),
    [state.status, policy],
  )

  const copyLog = useCallback(() => {
    if (!timeline.displayedRun) return
    void navigator.clipboard.writeText(copyAsText(timeline.displayedRun.view, state.filter, lang))
  }, [timeline.displayedRun, state.filter, lang])

  const canRender = scene.source !== null && gpuAvailable === true && !deviceLost
  const runLabel = label("controls.run", "Simulation run")
  const canPlay = Boolean(scene.player) && state.activeRun !== null

  return {
    wrapperRef,
    canvasEl,
    source: scene.source,
    canRender,
    handlePlayer: scene.handlePlayer,
    player: scene.player,
    activeRun: state.activeRun,
    mode: state.mode,
    tickIndex: timeline.tickIndex,
    stepIndex: timeline.stepIndex,
    hints: visibleHints,
    hintFrom: timeline.frameStart,
    hintLabels,
    nav,
    actionHint,
    publication: publication.publication,
    snapshot,
    canPlay,
    label,
    playPause: transport.playPause,
    reset: transport.reset,
    switchMode: transport.switchMode,
    seekTick: timeline.seekTick,
    seekStep: timeline.seekStep,
    runLabel,
    currentOrdinal: timeline.currentOrdinal,
    visibleSteps: timeline.visibleSteps,
    status: state.status,
    trail: state.trail,
    traceLabel,
    policy,
    beginAction: transitions.beginAction,
    problems,
    gpuAvailable,
    deviceLost,
    displayedRun: timeline.displayedRun,
    panelRun: state.panelRun,
    displayedPosition: timeline.displayedPosition,
    filter: state.filter,
    setFilter: state.setFilter,
    onHover,
    copyLog,
    history: history.history,
    activeHistoryId: history.activeHistoryId,
    selectHistory: history.selectHistory,
    panelLoading: state.panelLoading,
    lang,
  }
}

interface StageViewProps {
  source: SimSceneSource | null
  canRender: boolean
  /** Fill the stage's height, for fullscreen. */
  fill: boolean
  handlePlayer: (next: PonderPlayer | null) => void
  canvasEl: HTMLCanvasElement | null
  player: PonderPlayer | null
  activeRun: RunData | null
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

/** Overlay position: the scene tick in tick mode, the write count the step reached in event mode. */
function particlePosition(
  activeRun: RunData | null,
  mode: PlayMode,
  tickIndex: number,
  stepIndex: number,
): number {
  if (!activeRun) return -1
  if (mode === "tick") return tickIndex
  return activeRun.steps[stepIndex]?.writes ?? 0
}

function StageView({
  source,
  canRender,
  fill,
  handlePlayer,
  canvasEl,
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
}: StageViewProps) {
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
        externalNavigation
        externalTimeline
        fill={fill}
      />
      <SimParticleOverlay
        canvas={canvasEl}
        scene={scene}
        view={view}
        core={activeRun?.core ?? null}
        mode={mode}
        position={particlePosition(activeRun, mode, tickIndex, stepIndex)}
        boundsMin={boundsMin}
      />
      {mode === "event" ? (
        <SimEventHints
          canvas={canvasEl}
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
        <SimTickBanner canvas={canvasEl} tick={tickBanner.tick} text={tickBanner.text} />
      ) : null}
      {player && publication && actionHint ? (
        <SimActionHints
          player={player}
          time={player.getSnapshot().time}
          actions={actionHint}
          boundsMin={publication.manifest.bounds.min}
        />
      ) : null}
    </>
  )
}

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

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

interface RouteBarProps {
  trail: readonly TrailEntry[]
  status: Status
  playing: boolean
  policy: NodePolicy | null
  label: Translate
  onAction: (action: NodeAction) => void
  onRandomTick: (offer: RandomTickOffer) => void
  onRestart: () => void
}

const ROUTE_EDGE_BUTTON =
  "border-tech-line text-tech-main-dark flex min-h-7 items-baseline gap-2 border px-2 py-0.5 text-left text-sm hover:border-tech-signal hover:text-tech-signal disabled:cursor-default disabled:opacity-45 disabled:hover:border-tech-line disabled:hover:text-tech-main-dark"
const ROUTE_EDGE_SUFFIX = "text-tech-main/55 ml-auto shrink-0 font-mono text-xs"

function routeEdgeText(entry: TrailEntry, label: Translate): string {
  if (entry.action !== null) return entry.action
  if (typeof entry.label === "string") return entry.label
  return label(entry.label.key, entry.label.fallback)
}

/** The manifest graph in the large: the walked path and the current node's edges. */
function RouteBar({
  trail,
  status,
  playing,
  policy,
  label,
  onAction,
  onRandomTick,
  onRestart,
}: RouteBarProps) {
  const start = Math.max(0, trail.length - 4)
  const visible = trail.slice(start)
  const arrived = status !== "playing"
  const canInteract = status === "waiting" && !playing
  const ending = status === "finished" || (status === "waiting" && policy?.kind === "stop")
  const offer =
    policy?.kind === "actions" || policy?.kind === "stop" ? policy.randomTicks : undefined
  const randomTickText = offer
    ? label("randomTick", "Random tick (~{gt} gt)", { gt: offer.waitGt })
    : null

  return (
    <section className="border-tech-line flex flex-col border-t @2xl:min-h-20 @2xl:flex-row @2xl:items-stretch">
      <span className="text-tech-main/60 flex h-8 w-full shrink-0 items-center pl-3 font-mono text-xs tracking-[0.06em] uppercase @2xl:h-auto @2xl:w-14">
        {label("route.label", "Route")}
      </span>
      <div className="flex min-h-16 min-w-0 flex-1 items-center overflow-x-auto px-2">
        {start > 0 ? <span className="text-tech-main/50 px-1 font-mono text-xs">…</span> : null}
        <span
          className={cn(
            "border-tech-main-dark bg-tech-main-dark relative size-3 shrink-0 border",
            trail.length === 0 && "border-tech-signal",
          )}
          style={
            trail.length === 0
              ? { backgroundColor: arrived ? "var(--color-tech-signal)" : "transparent" }
              : undefined
          }
          title={label("route.start", "Start")}
        />
        {visible.map((entry, index) => {
          const last = index === visible.length - 1
          return (
            <Fragment key={`${entry.branchId}:${index}`}>
              <span className="flex w-24 shrink-0 flex-col items-stretch justify-center px-1">
                <span className="text-tech-main/65 truncate text-center font-mono text-xs">
                  {routeEdgeText(entry, label)}
                </span>
                <span className="flex items-center">
                  <span
                    className={cn(
                      "h-px flex-1",
                      last && playing ? "bg-tech-signal" : "bg-tech-main/40",
                    )}
                  />
                  <ChevronRight
                    aria-hidden
                    className={cn(
                      "-ml-1 size-3",
                      last && playing ? "text-tech-signal" : "text-tech-main/40",
                    )}
                  />
                </span>
              </span>
              <span
                className={cn(
                  "border-tech-main bg-tech-main relative size-3 shrink-0 border",
                  last && "border-2 border-tech-signal",
                )}
                style={
                  last
                    ? { backgroundColor: arrived ? "var(--color-tech-signal)" : "transparent" }
                    : undefined
                }
              />
            </Fragment>
          )
        })}
      </div>

      <div className="border-tech-line flex max-h-44 w-full shrink-0 flex-col gap-1 overflow-y-auto border-t px-3 py-2 @2xl:w-80 @2xl:border-t-0 @2xl:border-l">
        <span className="text-tech-main/60 font-mono text-xs tracking-[0.06em] uppercase">
          {ending ? label("route.end", "End of route") : label("route.next", "Next")}
          {!ending && playing ? (
            <span className="tracking-normal normal-case">
              {" "}
              {label("route.afterRun", "after this run")}
            </span>
          ) : null}
        </span>

        {ending ? (
          <>
            {status === "finished" ? (
              <p className="text-tech-main-dark m-0 truncate text-sm">
                {label("status.finished", "The simulation has finished.")}
              </p>
            ) : null}
            <button type="button" className={ROUTE_EDGE_BUTTON} onClick={onRestart}>
              {label("route.runAgain", "Run again")}
            </button>
            {offer && randomTickText ? (
              <button
                type="button"
                className={ROUTE_EDGE_BUTTON}
                disabled={playing}
                onClick={() => onRandomTick(offer)}>
                <span className="truncate">{randomTickText}</span>
              </button>
            ) : null}
          </>
        ) : policy?.kind === "actions" ? (
          <>
            {canInteract ? (
              <p className="text-tech-main-dark m-0 truncate text-sm">
                {label("status.waitingInput", "Waiting for input.")}
              </p>
            ) : null}
            {policy.actions.map((action) => (
              <button
                key={action.action}
                type="button"
                className={ROUTE_EDGE_BUTTON}
                disabled={!canInteract}
                title={`(${action.at.join(", ")})`}
                onClick={() => onAction(action)}>
                <span className="truncate">{action.action}</span>
              </button>
            ))}
            {offer && randomTickText ? (
              <button
                type="button"
                className={ROUTE_EDGE_BUTTON}
                disabled={!canInteract}
                onClick={() => onRandomTick(offer)}>
                <span className="truncate">{randomTickText}</span>
              </button>
            ) : null}
          </>
        ) : policy?.kind === "random" ? (
          policy.choices.map((choice) => (
            <button key={choice.branchId} type="button" className={ROUTE_EDGE_BUTTON} disabled>
              <span>{label("route.random", "random")}</span>
              <span className={ROUTE_EDGE_SUFFIX}>{Math.round(choice.weight * 100)}%</span>
            </button>
          ))
        ) : policy?.kind === "next" ? (
          <button type="button" className={ROUTE_EDGE_BUTTON} disabled>
            <span>{label("route.auto", "auto")}</span>
            <ChevronRight aria-hidden className="text-tech-main/50 ml-auto size-3.5" />
          </button>
        ) : null}
      </div>
    </section>
  )
}

interface TransportBarProps {
  snapshot: PonderPlayerSnapshot | null
  canPlay: boolean
  label: Translate
  playPause: () => void
  reset: () => void
  player: PonderPlayer | null
  mode: PlayMode
  switchMode: (next: PlayMode) => void
  activeRun: RunData | null
  tickIndex: number
  runLabel: string
  seekTick: (tick: number) => void
  currentOrdinal: number
  visibleSteps: { index: number; step: Step }[]
  seekStep: (index: number) => void
  /** Null where the browser has no fullscreen for elements (iPhone Safari). */
  fullscreen: { active: boolean; toggle: () => void } | null
  tickLabel: string
  stageText: string | null
  position: string
  onPrevious: (() => void) | null
  onNext: (() => void) | null
  previousLabel: string
  nextLabel: string
}

function TransportBar({
  snapshot,
  canPlay,
  label,
  playPause,
  reset,
  player,
  mode,
  switchMode,
  activeRun,
  tickIndex,
  runLabel,
  seekTick,
  currentOrdinal,
  visibleSteps,
  seekStep,
  fullscreen,
  tickLabel,
  stageText,
  position,
  onPrevious,
  onNext,
  previousLabel,
  nextLabel,
}: TransportBarProps) {
  return (
    <div className="border-tech-line flex flex-wrap items-center gap-1 border-t px-2 py-2">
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
      <IconButton
        className="size-7"
        label={previousLabel}
        onClick={onPrevious ?? undefined}
        disabled={onPrevious === null}>
        <ChevronLeft aria-hidden />
      </IconButton>
      <IconButton
        className="size-7"
        label={nextLabel}
        onClick={onNext ?? undefined}
        disabled={onNext === null}>
        <ChevronRight aria-hidden />
      </IconButton>

      <div className="min-w-40 flex-1 px-1">
        <div className="flex items-baseline gap-2 font-mono text-xs">
          <span className="text-tech-main-dark font-semibold tabular-nums">{tickLabel}</span>
          {stageText === null ? null : (
            <span className="text-tech-main/75 truncate">{stageText}</span>
          )}
          <span className="ml-auto flex shrink-0 items-baseline gap-2">
            <button
              type="button"
              aria-label={label("controls.mode", "Mode")}
              className="text-tech-main/70 hover:text-tech-signal border-b border-dotted"
              onClick={() => switchMode(mode === "tick" ? "event" : "tick")}>
              {mode === "tick"
                ? label("controls.ticks", "ticks")
                : label("controls.events", "events")}
            </button>
            <span className="text-tech-main/60 tabular-nums">{position}</span>
          </span>
        </div>
        <div className="mt-1">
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
        </div>
      </div>

      {fullscreen ? (
        <IconButton
          className="ml-auto size-7"
          label={
            fullscreen.active
              ? label("controls.exitFullscreen", "Exit fullscreen")
              : label("controls.fullscreen", "Fullscreen")
          }
          onClick={fullscreen.toggle}>
          {fullscreen.active ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
        </IconButton>
      ) : null}
    </div>
  )
}

function SimulationSession({ root, manifest }: SimPonderViewerProps) {
  const {
    wrapperRef,
    canvasEl,
    source,
    canRender,
    handlePlayer,
    player,
    activeRun,
    mode,
    tickIndex,
    stepIndex,
    hints,
    hintFrom,
    hintLabels,
    nav,
    actionHint,
    publication,
    snapshot,
    canPlay,
    label,
    playPause,
    reset,
    switchMode,
    seekTick,
    seekStep,
    runLabel,
    currentOrdinal,
    visibleSteps,
    status,
    trail,
    traceLabel,
    policy,
    beginAction,
    problems,
    gpuAvailable,
    deviceLost,
    displayedRun,
    panelRun,
    displayedPosition,
    filter,
    setFilter,
    onHover,
    copyLog,
    history,
    activeHistoryId,
    selectHistory,
    panelLoading,
    lang,
  } = useSimulationSession(root, manifest)
  const [shell, setShell] = useState<HTMLDivElement | null>(null)
  const fullscreen = useFullscreen(shell)
  const filled = fullscreen?.active === true

  return (
    <div
      ref={setShell}
      className={cn("@container w-full", filled ? "bg-tech-bg flex h-full flex-col" : "my-8")}>
      <div
        className={cn(
          "border-tech-line bg-surface-overlay grid w-full border",
          filled
            ? "min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] @2xl:grid-cols-[minmax(0,1fr)_22rem] @2xl:grid-rows-[minmax(0,1fr)]"
            : "@2xl:grid-cols-[minmax(0,1fr)_18rem]",
        )}>
        <div className={cn("@container min-w-0", filled && "flex min-h-0 flex-col")}>
          <div ref={wrapperRef} className={cn("relative", filled && "min-h-0 flex-1")}>
            <StageView
              source={source}
              canRender={canRender}
              handlePlayer={handlePlayer}
              canvasEl={canvasEl}
              player={player}
              activeRun={activeRun}
              mode={mode}
              tickIndex={tickIndex}
              stepIndex={stepIndex}
              hints={hints}
              hintFrom={hintFrom}
              hintLabels={hintLabels}
              tickBanner={mode === "event" && nav ? { tick: nav.tick, text: nav.tickLabel } : null}
              actionHint={actionHint}
              publication={publication}
              fill={filled}
            />
            <SimViewControls
              containerRef={wrapperRef}
              canvas={canvasEl}
              player={player}
              fullscreen={filled}
            />
          </div>

          <RouteBar
            trail={trail}
            status={status}
            playing={snapshot?.playing === true}
            policy={policy}
            label={label}
            onAction={(action) =>
              beginAction(action, action.action, action.half ?? "lower", action.action)
            }
            onRandomTick={(offer) =>
              beginAction(pickChoice(offer.choices, Math.random()), RANDOM_TICK_EDGE, "lower")
            }
            onRestart={reset}
          />

          <TransportBar
            snapshot={snapshot}
            canPlay={canPlay}
            label={label}
            playPause={playPause}
            reset={reset}
            player={player}
            mode={mode}
            switchMode={switchMode}
            activeRun={activeRun}
            tickIndex={tickIndex}
            runLabel={runLabel}
            seekTick={seekTick}
            currentOrdinal={currentOrdinal}
            visibleSteps={visibleSteps}
            seekStep={seekStep}
            fullscreen={fullscreen}
            tickLabel={nav?.tickLabel ?? ""}
            stageText={nav?.stageText ?? null}
            position={nav?.position ?? ""}
            onPrevious={nav?.onPrevious ?? null}
            onNext={nav?.onNext ?? null}
            previousLabel={nav?.previousLabel ?? label("stage.previousTick", "Previous tick")}
            nextLabel={nav?.nextLabel ?? label("stage.nextTick", "Next tick")}
          />
        </div>

        <aside className="border-tech-line min-w-0 border-t @2xl:h-0 @2xl:min-h-full @2xl:border-t-0 @2xl:border-l">
          <SimLogPanel
            edgeLabel={traceLabel}
            frames={displayedRun?.view ?? null}
            steps={displayedRun?.steps ?? null}
            stepIndex={displayedPosition}
            selectable={panelRun === null}
            following={snapshot?.playing === true}
            onSelectLine={(line) => {
              if (mode === "tick") seekTick(line.line.tick)
              else if (line.step !== null) seekStep(line.step)
            }}
            filter={filter}
            onFilterChange={setFilter}
            onHover={onHover}
            onCopy={copyLog}
            history={history}
            activeHistoryId={activeHistoryId}
            onSelectHistory={selectHistory}
            portal={filled ? shell : null}
            loading={panelLoading}
            lang={lang}
          />
        </aside>
      </div>

      {problems.map((problem) => (
        <p
          key={problem}
          className="border-tech-line text-tech-main/70 border-t px-3 py-2 font-mono text-xs whitespace-pre-wrap">
          {problem}
        </p>
      ))}

      <GpuNotice gpuAvailable={gpuAvailable} deviceLost={deviceLost} label={label} />
    </div>
  )
}

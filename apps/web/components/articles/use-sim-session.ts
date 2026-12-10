"use client"

import {
  type CoreHalf,
  LEAD_TICKS,
  loadBranchCore,
  loadBranchSteps,
  loadBranchView,
  loadSimPublication,
  type PlayMode,
  type SimPublication,
} from "@gtmc/microtiming/ponder"
import type { Pos, Sha, Step } from "@gtmc/microtiming/wire"
import { BlockPos, Selection } from "@gtmc/ponder"
import { useLocale, useTranslations } from "next-intl"
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import {
  type NodeAction,
  type NodePolicy,
  pickChoice,
  policyOf,
  type RandomTickOffer,
} from "@/lib/ponder/sim/graph"
import { buildHints, type HintKind, hintVisible } from "@/lib/ponder/sim/hints"
import { copyAsText, DEFAULT_LOG_FILTER, type LogFilter } from "@/lib/ponder/sim/log"
import { pickAction } from "@/lib/ponder/sim/pick"
import {
  type ActiveRun,
  failureOf,
  initialPlayback,
  liveRun,
  paceRun,
  phaseOf,
  type Phase,
  type PlaybackState,
  reduce,
  type RunData,
  shownRun,
  type TrailEdge,
} from "@/lib/ponder/sim/playback"
import { simSceneSource } from "@/lib/ponder/sim/source"
import { type Stage, STAGE_OF_PHASE } from "@/lib/ponder/sim/stages"

import type { TransportCursor } from "./sim-transport"

const MAX_CACHED_RUNS = 8
const MAX_HISTORY = 64
const NO_FRAMES: readonly number[] = []
const HOVER_SLOT = "log-hover"
const NO_SUBSCRIBE = () => () => {}
const NULL_SNAPSHOT = () => null
const GPU_SERVER = (): null => null
const gpuSnapshot = (): boolean | null =>
  typeof navigator === "undefined" ? null : Boolean(navigator.gpu)

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

/** The publication's own load state: the manifest every scene is built from. */
type Publication =
  | { kind: "loading" }
  | { kind: "ready"; publication: SimPublication }
  | { kind: "failed"; error: string }

/** The log's source: the live run follows the player; a history run is pinned and loaded. */
type LogSource =
  | { kind: "live" }
  | {
      kind: "history"
      id: string
      status: "loading" | "ready" | "failed"
      run: ActiveRun | null
      error: string | null
    }

/** A seek to an ineffective step holds it until playback moves off that exact time. */
type CursorPin = { kind: "track" } | { kind: "pin"; run: ActiveRun; step: number; time: number }

interface HistoryEntry {
  readonly id: string
  readonly label: string
  readonly branchId: Sha
  readonly half: CoreHalf
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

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

/** Where the live run's clock stands: the tick, the step, and the frame the stage shows. */
function timelineOf(
  snapshot: PonderPlayerSnapshot | null,
  mode: PlayMode,
  active: ActiveRun | null,
  pin: CursorPin,
) {
  if (!active) {
    return { tickIndex: 0, frames: NO_FRAMES, stepIndex: -1, frameStart: -1, currentStep: null }
  }
  const playTime = snapshot ? Math.max(0, Math.round(snapshot.time)) : 0
  const tickIndex = Math.min(Math.max(playTime - LEAD_TICKS, 0), active.core.frames.length)
  const { frames } = active
  const tickStep = stepAtTick(active.steps, tickIndex)
  const effective = active.steps.flatMap((step, index) => (step.effective ? [index] : []))
  // An ineffective step has no scene tick of its own; a seek pins it on its shared tick.
  const pinned =
    pin.kind === "pin" && pin.run === active && pin.time === playTime ? pin.step : undefined
  const stepIndex =
    mode === "event" ? (pinned ?? lastEffectiveAt(effective, frames, playTime)) : tickStep
  // First step the current frame shows: the step itself in event mode, the tick's first in tick mode.
  const frameStart = mode === "tick" ? stepAtTick(active.steps, tickIndex - 1) + 1 : stepIndex
  return { tickIndex, frames, stepIndex, frameStart, currentStep: active.steps[stepIndex] ?? null }
}

/** The steps the log filter shows, and where the cursor sits among them. */
function visibleOf(active: ActiveRun | null, stepIndex: number) {
  const steps: { index: number; step: Step }[] = []
  if (active) {
    for (const [index, step] of active.steps.entries()) {
      if (active.paced.has(index)) steps.push({ index, step })
    }
  }
  return {
    steps,
    ordinal: Math.max(
      0,
      steps.findLastIndex((entry) => entry.index <= stepIndex),
    ),
    previous: steps.findLast((entry) => entry.index < stepIndex) ?? null,
    next: steps.find((entry) => entry.index > stepIndex) ?? null,
  }
}

/** What the trace panel shows: the live run following the player, or a pinned history run. */
function logViewOf(
  source: LogSource,
  playback: PlaybackState,
  stepIndex: number,
  history: readonly HistoryEntry[],
  activeHistoryId: string,
) {
  const traceLabel =
    history.find((entry) => entry.id === activeHistoryId)?.label ??
    playback.trail.at(-1)?.label ??
    null
  if (source.kind === "history") {
    return {
      displayedRun: source.run,
      selectable: false,
      displayedPosition: Math.max((source.run?.steps.length ?? 0) - 1, 0),
      logLoading: source.status === "loading",
      traceLabel,
    }
  }
  return {
    displayedRun: shownRun(playback),
    selectable: true,
    displayedPosition: stepIndex,
    logLoading: false,
    traceLabel,
  }
}

/** Clickable actions exist only while a node waits for declared input. */
function actionHintOf(phase: Phase, policy: NodePolicy | null): readonly NodeAction[] | null {
  return phase === "waiting" && policy?.kind === "actions" ? policy.actions : null
}

/** Plays one published simulation: publication, playback machine, scenes, cursor and log. */
export function useSimSession(root: string, manifest: Sha) {
  const t = useTranslations("ponderPlayback")
  const locale = useLocale()
  const lang: "zh" | "en" = locale === "zh" ? "zh" : "en"
  const label = useCallback<Translate>(
    (key, fallback, values) => {
      // `t` reports a missing key through next-intl's console error before returning; ask first.
      if (t.has(key)) return values ? t(key, values) : t(key)
      if (!values) return fallback
      return fallback.replaceAll(/\{(\w+)\}/g, (match, name: string) =>
        name in values ? String(values[name]) : match,
      )
    },
    [t],
  )
  const [publication, setPublication] = useState<Publication>({ kind: "loading" })
  useEffect(() => {
    let cancelled = false
    void loadSimPublication(root, manifest)
      .then((loaded) => {
        if (!cancelled) setPublication({ kind: "ready", publication: loaded })
      })
      .catch((error: unknown) => {
        if (!cancelled) setPublication({ kind: "failed", error: messageOf(error) })
      })
    return () => {
      cancelled = true
    }
  }, [root, manifest])
  const ready = publication.kind === "ready" ? publication.publication : null
  const [playback, dispatch] = useReducer(reduce, initialPlayback(""))
  const attemptRef = useRef(0)
  useEffect(() => {
    if (ready) dispatch({ type: "reset", root: ready.manifest.defaultRootNodeId })
  }, [ready])
  const [filter, setFilter] = useState<LogFilter>(DEFAULT_LOG_FILTER)
  const policy = useMemo(() => {
    if (!ready) return null
    try {
      return policyOf(ready.manifest, playback.nodeId)
    } catch {
      return null
    }
  }, [ready, playback.nodeId])
  const phase = phaseOf(playback.run, policy)
  const [player, setPlayer] = useState<PonderPlayer | null>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const playerRef = useRef<PonderPlayer | null>(null)
  const sceneCacheRef = useRef<{ player: PonderPlayer; scenes: Map<string, number> } | null>(null)
  const source = useMemo(() => (ready ? simSceneSource(ready) : null), [ready])
  const runsRef = useRef(new Map<string, RunData>())
  const inflightRef = useRef(new Map<string, Promise<RunData>>())
  const handlePlayer = useCallback((next: PonderPlayer | null) => {
    playerRef.current = next
    if (sceneCacheRef.current && sceneCacheRef.current.player !== next) sceneCacheRef.current = null
    setPlayer(next)
  }, [])
  /** Applies a scene build unless a newer attempt (or a reset) superseded it. */
  const commitScene = useCallback(
    (attempt: number, index: number, time: number, run: ActiveRun, play: boolean): boolean => {
      if (attemptRef.current !== attempt) return false
      const current = playerRef.current
      if (!current) throw new Error(`publication at ${root}: viewer is not ready`)
      current.setIndex(index, { keepCamera: true })
      current.seek(time)
      if (play) current.play()
      dispatch({ type: "built", attempt, run })
      return true
    },
    [root],
  )
  const fail = useCallback((attempt: number, error: unknown) => {
    if (attemptRef.current === attempt) {
      dispatch({ type: "failed", attempt, error: messageOf(error) })
    }
  }, [])
  const loadRun = useCallback(
    async (branchId: Sha, half: CoreHalf): Promise<RunData> => {
      if (!ready) throw new Error(`publication at ${root}: manifest is not loaded`)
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
      const branch = ready.manifest.branches[branchId]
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
    [ready, root],
  )
  const ensureScene = useCallback(
    async (
      branchId: Sha,
      half: CoreHalf,
      playMode: PlayMode,
      logFilter: LogFilter,
    ): Promise<{ index: number; run: ActiveRun }> => {
      const current = playerRef.current
      if (!current || !source || !ready) {
        throw new Error(`publication at ${root}: viewer is not ready`)
      }
      const loaded = await loadRun(branchId, half)
      const run = paceRun(loaded, logFilter, lang)
      let cache = sceneCacheRef.current
      if (!cache || cache.player !== current) {
        cache = { player: current, scenes: new Map() }
        sceneCacheRef.current = cache
      }
      // Event pacing follows the filter; tick scenes do not depend on it.
      const key = `${branchId}:${playMode}:${half}${playMode === "event" ? `:${JSON.stringify(logFilter)}` : ""}`
      const existing = cache.scenes.get(key)
      if (existing !== undefined) return { index: existing, run }
      const branch = ready.manifest.branches[branchId]
      if (!branch) throw new Error(`publication at ${root}: unknown branch ${branchId}`)
      const built = source.branchScene(
        branch,
        loaded.core,
        loaded.steps,
        playMode,
        half,
        locale,
        run.paced,
      )
      const index = current.addScene(built.storyBoard, built.template)
      cache.scenes.set(key, index)
      return { index, run }
    },
    [lang, loadRun, locale, ready, root, source],
  )
  const snapshot: PonderPlayerSnapshot | null = useSyncExternalStore(
    player ? player.subscribe : NO_SUBSCRIBE,
    player ? player.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT,
  )
  const gpuAvailable = useSyncExternalStore(NO_SUBSCRIBE, gpuSnapshot, GPU_SERVER)
  const deviceLost = snapshot?.status === "device-lost"
  const canRender = source !== null && gpuAvailable === true && !deviceLost
  const playing = snapshot?.playing === true
  const finished = snapshot?.finished ?? false
  const active = liveRun(playback)
  const canPlay = player !== null && active !== null
  const mode = playback.mode
  const [pin, setPin] = useState<CursorPin>({ kind: "track" })
  const { tickIndex, frames, stepIndex, frameStart, currentStep } = timelineOf(
    snapshot,
    mode,
    active,
    pin,
  )
  const visible = useMemo(() => visibleOf(active, stepIndex), [active, stepIndex])
  const {
    steps: visibleSteps,
    ordinal: currentOrdinal,
    previous: previousVisible,
    next: nextVisible,
  } = visible
  const seekTick = useCallback((tick: number) => {
    playerRef.current?.pause()
    playerRef.current?.seek(LEAD_TICKS + tick)
  }, [])
  const seekStep = useCallback(
    (index: number) => {
      const current = playerRef.current
      const time = frames[index]
      if (!current || !active || time === undefined) return
      current.pause()
      current.seek(time)
      setPin({ kind: "pin", run: active, step: index, time })
    },
    [active, frames, setPin],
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
  const cursor = useMemo((): TransportCursor => {
    const tickMode = mode === "tick"
    const stage = !tickMode && currentStep ? STAGE_OF_PHASE[currentStep.phase] : null
    const previous = !active
      ? null
      : tickMode
        ? tickIndex > 0
          ? () => seekTick(tickIndex - 1)
          : null
        : previousVisible
          ? () => seekStep(previousVisible.index)
          : null
    const next = !active
      ? null
      : tickMode
        ? tickIndex < active.core.frames.length
          ? () => seekTick(tickIndex + 1)
          : null
        : nextVisible
          ? () => seekStep(nextVisible.index)
          : null
    return {
      tickLabel: active
        ? label("stage.tick", "Tick {tick}", {
            tick: tickMode ? tickIndex : (currentStep?.tick ?? 0),
          })
        : "",
      stage: stage ? stageLabels[stage] : null,
      position: !active
        ? ""
        : tickMode
          ? `${tickIndex} / ${active.core.frames.length}`
          : `${currentOrdinal + 1} / ${Math.max(visibleSteps.length, 1)}`,
      ordinal: active ? (tickMode ? tickIndex : currentOrdinal) : 0,
      steps: active ? visibleSteps : [],
      previous,
      next,
      previousLabel: label(
        tickMode ? "stage.previousTick" : "event.previous",
        tickMode ? "Previous tick" : "Previous event",
      ),
      nextLabel: label(
        tickMode ? "stage.nextTick" : "event.next",
        tickMode ? "Next tick" : "Next event",
      ),
    }
  }, [
    active,
    currentOrdinal,
    currentStep,
    label,
    mode,
    nextVisible,
    previousVisible,
    seekStep,
    seekTick,
    stageLabels,
    tickIndex,
    visibleSteps,
  ])
  const [logSource, setLogSource] = useState<LogSource>({ kind: "live" })
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [activeHistoryId, setActiveHistoryId] = useState("")
  const liveIdRef = useRef("")
  const historySeqRef = useRef(0)
  const recordRun = useCallback(
    (branchId: Sha, half: CoreHalf, edgeLabel: string, playMode: PlayMode) => {
      const id = `${branchId}:${playMode}:${half}:${historySeqRef.current}`
      historySeqRef.current += 1
      liveIdRef.current = id
      setActiveHistoryId(id)
      setHistory((previous) =>
        [{ id, label: `${edgeLabel} ${playMode}`, branchId, half }, ...previous].slice(
          0,
          MAX_HISTORY,
        ),
      )
      setLogSource({ kind: "live" })
    },
    [],
  )
  const begin = useCallback(
    (target: { branchId: Sha; to: Sha }, edgeLabel: string, half: CoreHalf) => {
      if (playback.run.kind === "building") return
      const attempt = ++attemptRef.current
      const edge: TrailEdge = {
        id: `${target.branchId}:${attempt}`,
        to: target.to,
        branchId: target.branchId,
        label: edgeLabel,
      }
      const playMode = playback.mode
      dispatch({ type: "begin", edge, mode: playMode, attempt })
      // The run continues the shown picture and the reader's camera.
      void ensureScene(target.branchId, half, playMode, filter)
        .then(({ index, run }) => {
          if (commitScene(attempt, index, LEAD_TICKS, run, true)) {
            recordRun(target.branchId, half, edgeLabel, playMode)
          }
        })
        .catch((error: unknown) => fail(attempt, error))
    },
    [commitScene, ensureScene, fail, filter, playback.mode, playback.run.kind, recordRun],
  )
  const beginAction = useCallback(
    (action: NodeAction, half?: CoreHalf) => {
      begin(
        { branchId: action.branchId, to: action.to },
        action.action,
        half ?? action.half ?? "lower",
      )
    },
    [begin],
  )
  const randomTick = useCallback(
    (offer: RandomTickOffer) => {
      begin(
        pickChoice(offer.choices, Math.random()),
        label("route.randomTicks", "random tick"),
        "lower",
      )
    },
    [begin, label],
  )
  const switchMode = useCallback(
    (next: PlayMode) => {
      if (next === playback.mode || playback.run.kind === "building") return
      const run = playback.run
      const attempt = ++attemptRef.current
      if (run.kind !== "playing" && run.kind !== "resting") {
        dispatch({ type: "rebuild", mode: next, attempt })
        return
      }
      const current = playerRef.current
      if (!current) return
      dispatch({ type: "rebuild", mode: next, attempt })
      current.pause()
      // Event scenes hold their source state; tick scenes keep playing.
      const time = next === "tick" ? LEAD_TICKS + (currentStep?.tick ?? 0) : null
      void ensureScene(run.edge.branchId, run.run.half, next, filter)
        .then(({ index, run: built }) =>
          commitScene(
            attempt,
            index,
            time ?? built.frames[stepIndex] ?? LEAD_TICKS,
            built,
            next === "tick",
          ),
        )
        .catch((error: unknown) => fail(attempt, error))
    },
    [commitScene, currentStep, ensureScene, fail, filter, playback.mode, playback.run, stepIndex],
  )
  const restart = useCallback(() => {
    if (!ready) return
    attemptRef.current += 1
    const last = playback.lastRun
    setLogSource(
      last
        ? { kind: "history", id: activeHistoryId, status: "ready", run: last, error: null }
        : { kind: "live" },
    )
    setPin({ kind: "track" })
    dispatch({ type: "reset", root: ready.manifest.defaultRootNodeId })
    playerRef.current?.pause()
    playerRef.current?.setIndex(0)
    playerRef.current?.seek(LEAD_TICKS)
  }, [activeHistoryId, playback.lastRun, ready, setPin])
  const playPause = useCallback(() => {
    if (!playerRef.current || !active) return
    if (playing) playerRef.current.pause()
    else playerRef.current.play()
  }, [active, playing])

  // Once a run rests, its node's policy decides whether the walk continues by itself.
  useEffect(() => {
    const run = playback.run
    if (run.kind !== "idle" && run.kind !== "resting") return
    if (!policy) return
    const half: CoreHalf = run.kind === "resting" ? run.run.half : "lower"
    if (policy.kind === "next") {
      begin({ branchId: policy.branchId, to: policy.to }, label("route.auto", "auto"), half)
    } else if (policy.kind === "random") {
      begin(pickChoice(policy.choices, Math.random()), label("route.random", "random"), half)
    }
  }, [begin, label, playback.run, policy])

  // The scene reached its last tick; the reducer ignores repeats.
  useEffect(() => {
    if (finished && playback.run.kind === "playing") {
      dispatch({ type: "ended", attempt: playback.run.attempt })
    }
  }, [finished, playback.run])

  // Event pacing is part of the scene; rebuild it for a new filter and stay on the current step.
  useEffect(() => {
    const run = playback.run
    if (playback.mode !== "event") return
    if (run.kind !== "playing" && run.kind !== "resting") return
    if (run.run.filter === filter) return
    const attempt = ++attemptRef.current
    dispatch({ type: "rebuild", mode: "event", attempt })
    const resume = playing
    void ensureScene(run.edge.branchId, run.run.half, "event", filter)
      .then(({ index, run: built }) =>
        commitScene(attempt, index, built.frames[stepIndex] ?? LEAD_TICKS, built, resume),
      )
      .catch((error: unknown) => fail(attempt, error))
  }, [commitScene, ensureScene, fail, filter, playback.mode, playback.run, playing, stepIndex])
  const selectHistory = useCallback(
    (id: string) => {
      setActiveHistoryId(id)
      if (id === liveIdRef.current) {
        setLogSource({ kind: "live" })
        return
      }
      const entry = history.find((item) => item.id === id)
      if (!entry) return
      const settle = (next: LogSource) =>
        setLogSource((previous) =>
          previous.kind === "history" && previous.id === id ? next : previous,
        )
      setLogSource({ kind: "history", id, status: "loading", run: null, error: null })
      loadRun(entry.branchId, entry.half)
        .then((loaded) =>
          settle({
            kind: "history",
            id,
            status: "ready",
            run: paceRun(loaded, filter, lang),
            error: null,
          }),
        )
        .catch((error: unknown) =>
          settle({ kind: "history", id, status: "failed", run: null, error: messageOf(error) }),
        )
    },
    [filter, history, lang, loadRun],
  )
  const { displayedRun, selectable, displayedPosition, logLoading, traceLabel } = logViewOf(
    logSource,
    playback,
    stepIndex,
    history,
    activeHistoryId,
  )
  const copyLog = useCallback(() => {
    if (!displayedRun) return
    void navigator.clipboard.writeText(copyAsText(displayedRun.view, displayedRun.filter, lang))
  }, [displayedRun, lang])
  const runHints = useMemo(() => (active ? buildHints(active.view, active.steps) : null), [active])
  const hints = useMemo(
    () => runHints?.filter((hint) => hintVisible(hint, filter)) ?? null,
    [filter, runHints],
  )
  const actionHint = actionHintOf(phase, policy)

  // Canvas picking, only at a waiting node with declared actions.
  useEffect(() => {
    if (!canvas || !player || !ready || phase !== "waiting" || policy?.kind !== "actions") return
    const actions = policy.actions
    const boundsMin = ready.manifest.bounds.min
    const hitAt = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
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
      if (hit) beginAction(hit.action, hit.half)
    }
    // Only a resting mouse or pen gets the hand; a drag keeps the default cursor.
    const onMove = (event: PointerEvent): void => {
      if (event.pointerType === "touch" || event.buttons !== 0) return
      canvas.style.cursor = hitAt(event) ? "pointer" : ""
    }
    canvas.addEventListener("click", onClick)
    canvas.addEventListener("pointermove", onMove)
    return () => {
      canvas.removeEventListener("click", onClick)
      canvas.removeEventListener("pointermove", onMove)
      canvas.style.cursor = ""
    }
  }, [beginAction, canvas, phase, player, policy, ready])
  const hoverFrameRef = useRef<number | null>(null)
  const hoverPendingRef = useRef<readonly Pos[] | null>(null)
  const flushHover = useCallback(() => {
    hoverFrameRef.current = null
    const positions = hoverPendingRef.current
    hoverPendingRef.current = null
    const current = playerRef.current
    if (!current || !ready || !positions) return
    const min = ready.manifest.bounds.min
    const blocks = positions.map((p) => new BlockPos(p[0] - min[0], p[1] - min[1], p[2] - min[2]))
    current.getScene().outliner.showCluster("input", HOVER_SLOT, new Selection(blocks))
    current.invalidate()
  }, [ready])
  const onHover = useCallback(
    (positions: readonly Pos[]) => {
      hoverPendingRef.current = positions
      if (hoverFrameRef.current === null) hoverFrameRef.current = requestAnimationFrame(flushHover)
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
  const problems = [
    publication.kind === "failed" ? publication.error : null,
    failureOf(playback),
    logSource.kind === "history" ? logSource.error : null,
  ].filter((entry): entry is string => Boolean(entry))

  return {
    source,
    canRender,
    canvas,
    handleCanvas: setCanvas,
    handlePlayer,
    player,
    snapshot,
    canPlay,
    publication: ready,
    gpuAvailable,
    deviceLost,
    problems,
    playback,
    phase,
    policy,
    beginAction,
    randomTick,
    restart,
    playPause,
    switchMode,
    mode,
    tickIndex,
    stepIndex,
    seekTick,
    seekStep,
    cursor,
    hints,
    hintFrom: frameStart,
    hintLabels,
    actionHint,
    onHover,
    filter,
    setFilter,
    displayedRun,
    selectable,
    displayedPosition,
    logLoading,
    history,
    activeHistoryId,
    selectHistory,
    copyLog,
    traceLabel,
    label,
    lang,
  }
}

"use client"

import type { LiveProjection, LiveTick, PageMessage, WorkerMessage } from "@gtmc/microtiming/live"
import type { SimFailure } from "@gtmc/microtiming/runtime"
import { type Change, type DoorHalf, LIVE_LEAD } from "@gtmc/microtiming/wire"
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"

import type { LiveSource } from "@/lib/microtiming/live-source"
import { type LiveStage, liveStage, liveStageSource } from "@/lib/ponder/live-stage"
import type { PonderPlayer, PonderPlayerSnapshot } from "@/lib/ponder/render/player"
import type { PonderSceneSource } from "@/lib/ponder/render/source"

import type { MicrotimingParticleHandle } from "./microtiming-particle-overlay"
import type { PlaybackSpeed } from "./use-microtiming-session"

type Mode = "tick" | "event"
type Ready = Extract<WorkerMessage, { type: "ready" }>
type Failure = {
  kind: "failed"
  tick: number
  cause: SimFailure | { code: "WORKER" | "ASSET"; message: string }
}
type Status = { kind: "opening" } | { kind: "running" } | { kind: "device-lost" } | Failure
type Landing = "start" | "end"
type BufferedTick = Extract<WorkerMessage, { type: "ticks" }>["items"][number]
type EventTick = NonNullable<BufferedTick["detail"]> & { landing?: Landing }

type ClockState = {
  status: Status
  playing: boolean
  mode: Mode
  tick: number
  oldest: number
  newest: number
  /** The worker stopped at `newest` because the world froze; it resumes on a click. */
  waiting: boolean
  history: boolean
}

type Pending =
  | { kind: "seek"; tick: number }
  | { kind: "event"; tick: number; cells: Change[] | null; landing?: Landing }
  | { kind: "rewind"; tick: number; click: ClickMessage }
  | { kind: "reset" }

export type LiveClock = ClockState & {
  pending: Pending | null
  replayFrom: number | null
  acknowledged: number
  eventFinished: boolean
  buffer: Map<number, BufferedTick>
}

export function consumeTick(clock: LiveClock): LiveTick | undefined {
  if (clock.status.kind !== "running" || !clock.playing || clock.mode !== "tick") return
  const item = clock.buffer.get(clock.tick + 1)
  if (!item) return
  clock.buffer.delete(item.tick)
  clock.tick = item.tick
  if (item.tick >= clock.newest - LIVE_LEAD) clock.history = false
  return item
}

type ClickMessage = Extract<PageMessage, { type: "click" }>
type RewindMessage = Extract<PageMessage, { type: "rewind" }>

export function clickAtCursor(
  clock: LiveClock,
  actionId: string,
  half?: DoorHalf,
): [ClickMessage] | [RewindMessage, ClickMessage] {
  const click: ClickMessage = { type: "click", actionId, ...(half && { half }) }
  if (!clock.history || clock.tick >= clock.newest) return [click]
  clock.buffer.clear()
  clock.history = false
  return [{ type: "rewind", tick: clock.tick }, click]
}

const OPENING: ClockState = {
  status: { kind: "opening" },
  playing: true,
  mode: "tick",
  tick: 0,
  oldest: 0,
  newest: 0,
  waiting: false,
  history: false,
}

export function initialClock(): LiveClock {
  return {
    ...OPENING,
    buffer: new Map(),
    pending: null,
    replayFrom: null,
    acknowledged: 0,
    eventFinished: false,
  }
}

export function seekCursor(clock: LiveClock, tick: number): number {
  const target = Math.max(clock.oldest, Math.min(clock.newest, tick))
  clock.playing = false
  // Only an explicit seek makes the worker's normal lead part of the reader's history.
  clock.history = target < clock.newest
  return target
}

type LiveView = ClockState & { target: number | null }
const OPENING_VIEW: LiveView = { ...OPENING, target: null }
const NO_SUBSCRIBE = () => () => {}
const NO_SNAPSHOT = () => null

export interface LiveSession extends LiveView {
  ready: Ready | null
  event: EventTick | null
  source: PonderSceneSource | null
  stage: RefObject<LiveStage | null>
  player: PonderPlayer | null
  snapshot: PonderPlayerSnapshot | null
  canvas: HTMLCanvasElement | null
  speed: PlaybackSpeed
  tps: number | null
  particles: RefObject<MicrotimingParticleHandle | null>
  handlePlayer: (player: PonderPlayer | null) => void
  handleCanvas: (canvas: HTMLCanvasElement | null) => void
  setSpeed: (speed: PlaybackSpeed) => void
  switchMode: () => void
  seek: (tick: number, landing?: Landing) => void
  seekEvent: (time: number, pause: boolean) => void
  togglePlaying: () => void
  click: (actionId: string, half?: DoorHalf) => void
  reset: () => void
  finishEvent: (projection: LiveProjection) => void
}

export function useMicrotimingLive(source: LiveSource): LiveSession {
  const clockRef = useRef<LiveClock | null>(null)
  const clock = useCallback(() => clockRef.current!, [])
  const worker = useRef<Worker | null>(null)
  const stage = useRef<LiveStage | null>(null)
  const playerRef = useRef<PonderPlayer | null>(null)
  const [attachedPlayer, setPlayer] = useState<PonderPlayer | null>(null)
  const snapshot = useSyncExternalStore(
    attachedPlayer?.subscribe ?? NO_SUBSCRIBE,
    attachedPlayer?.getSnapshot ?? NO_SNAPSHOT,
    NO_SNAPSHOT,
  )
  const deviceLost = snapshot?.status === "device-lost"
  const player = deviceLost ? null : attachedPlayer
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState<Ready | null>(null)
  const [speed, setSpeed] = useState<PlaybackSpeed>(1)
  // Event mode plays each tick as a Ponder scene; tick mode paces its own clock by `speed`.
  useEffect(() => player?.setSpeed(speed), [player, speed])
  const [tps, setTps] = useState<number | null>(null)
  const [event, setEvent] = useState<EventTick | null>(null)
  const [view, setView] = useState<LiveView>(OPENING_VIEW)
  const particles = useRef<MicrotimingParticleHandle>(null)
  const cells = useRef<Change[] | null>(null)
  const sceneSource = useMemo(
    () => (ready ? liveStageSource(source.key, ready.cells, ready.bounds) : null),
    [ready, source.key],
  )

  const publish = useCallback(() => {
    const { status, playing, mode, tick, oldest, newest, waiting, history, pending } = clock()
    const target = pending && "tick" in pending ? pending.tick : null
    setView({ status, playing, mode, tick, oldest, newest, waiting, history, target })
  }, [clock])

  const send = useCallback((message: PageMessage) => {
    worker.current?.postMessage(message)
  }, [])

  const played = useCallback(
    (tick: number) => {
      const state = clock()
      if (tick <= state.acknowledged) return
      state.acknowledged = tick
      send({ type: "played", tick })
    },
    [clock, send],
  )

  const load = useCallback((next: Change[]) => {
    cells.current = next
    stage.current?.load(next)
    particles.current?.clear()
  }, [])

  const fail = useCallback(
    (tick: number, cause: Failure["cause"]) => {
      const state = clock()
      state.status = { kind: "failed", tick, cause }
      state.playing = false
      state.pending = null
      state.replayFrom = null
      playerRef.current?.pause()
      publish()
    },
    [clock, publish],
  )

  const showEvent = useCallback(
    (detail: EventTick) => {
      const state = clock()
      state.tick = detail.projection.tick
      state.pending = null
      for (const buffered of state.buffer.keys()) {
        if (buffered <= state.tick) state.buffer.delete(buffered)
      }
      setEvent(detail)
      played(state.tick)
      publish()
    },
    [clock, played, publish],
  )

  const seekTo = useCallback(
    (tick: number, continuing = false, landing?: Landing) => {
      const state = clock()
      state.replayFrom = null
      playerRef.current?.pause()
      state.eventFinished = false
      if (continuing && tick >= state.newest - LIVE_LEAD) state.history = false
      if (!continuing) particles.current?.clear()
      if (state.mode === "event" && tick > state.oldest) {
        const detail = state.buffer.get(tick)?.detail
        if (detail) {
          showEvent({ ...detail, landing })
          return
        }
        state.pending = { kind: "event", tick, cells: null, landing }
        send({ type: "snapshot", tick: tick - 1 })
        send({ type: "replay", from: tick, to: tick, detail: true })
      } else {
        state.pending = { kind: "seek", tick }
        send({ type: "snapshot", tick })
      }
      setEvent(null)
      publish()
    },
    [clock, publish, send, showEvent],
  )

  const advanceEvent = useCallback(() => {
    const state = clock()
    if (
      state.status.kind !== "running" ||
      state.mode !== "event" ||
      !state.playing ||
      state.pending ||
      !state.eventFinished
    ) {
      return
    }
    if (state.tick < state.newest) seekTo(Math.max(state.tick + 1, state.oldest + 1), true)
  }, [clock, seekTo])

  useLayoutEffect(() => {
    if (deviceLost) return
    // Activity keeps refs and state while the worker is gone. Each worker starts at tick zero.
    if (clockRef.current) {
      cells.current = null
      setReady(null)
      setEvent(null)
      setTps(null)
      setView(OPENING_VIEW)
    }
    const state = initialClock()
    clockRef.current = state
    const controller = new AbortController()
    const { signal } = controller
    const host = new Worker(new URL("../../lib/microtiming/live.worker.ts", import.meta.url), {
      type: "module",
    })
    worker.current = host
    const onError = (error: ErrorEvent) =>
      fail(state.tick, { code: "WORKER", message: error.message })
    const onMessage = ({ data }: MessageEvent<WorkerMessage>) => {
      const request = state.pending
      if (
        request?.kind === "rewind" &&
        data.type !== "rewound" &&
        data.type !== "expired" &&
        data.type !== "window"
      ) {
        return
      }
      if (request?.kind === "reset" && data.type !== "reset") return
      switch (data.type) {
        case "ready":
          state.status = { kind: "running" }
          cells.current = data.cells
          setReady(data)
          publish()
          break
        case "ticks":
          for (const item of data.items) {
            if (item.tick > state.tick) state.buffer.set(item.tick, item)
          }
          break
        case "window":
          state.oldest = data.oldest
          state.newest = data.newest
          state.waiting = data.waiting
          publish()
          advanceEvent()
          break
        case "stats":
          setTps(data.tps)
          break
        case "expired":
          if (
            data.request === "rewind" &&
            request?.kind === "rewind" &&
            request.tick === data.tick
          ) {
            seekTo(state.oldest)
          } else if (
            (data.request === "snapshot" &&
              request?.kind === "seek" &&
              request.tick === data.tick) ||
            (request?.kind === "event" &&
              request.tick === data.tick + (data.request === "snapshot" ? 1 : 0)) ||
            (data.request === "replay" && state.replayFrom === data.tick)
          ) {
            seekTo(state.oldest)
          }
          break
        case "failed":
          fail(data.tick, { code: data.code, message: data.message, details: data.details })
          break
        case "snapshot":
          if (request?.kind === "event" && data.tick === request.tick - 1) {
            request.cells = data.cells
          } else if (request?.kind === "seek" && data.tick === request.tick) {
            state.tick = data.tick
            state.pending = null
            load(data.cells)
            for (const buffered of state.buffer.keys()) {
              if (buffered <= state.tick) state.buffer.delete(buffered)
            }
            played(state.tick)
            state.eventFinished = state.mode === "event"
            publish()
            advanceEvent()
          }
          break
        case "replayed":
          if (data.detail) {
            if (request?.kind !== "event" || request.tick !== data.from || !request.cells) break
            showEvent({
              cells: request.cells,
              projection: data.projections[0]!,
              queueSeed: data.queueSeed,
              landing: request.landing,
            })
          } else if (state.replayFrom === data.from) {
            state.replayFrom = null
            for (const item of data.items) {
              if (item.tick > state.tick) state.buffer.set(item.tick, item)
            }
          }
          break
        case "rewound":
          if (request?.kind !== "rewind") break
          state.pending = null
          state.newest = data.tick
          state.acknowledged = data.tick
          load(data.cells)
          publish()
          send(request.click)
          send({ type: "played", tick: data.tick })
          if (state.mode === "event") seekTo(data.tick)
          break
        case "reset":
          state.pending = null
          state.status = { kind: "running" }
          state.tick = state.oldest = state.newest = state.acknowledged = 0
          state.eventFinished = state.mode === "event"
          if (state.eventFinished) send({ type: "detail", on: true })
          state.history = false
          state.playing = true
          load(data.cells)
          setTps(null)
          publish()
          break
      }
    }
    host.addEventListener("message", onMessage)
    host.addEventListener("error", onError)
    void source
      .load(signal)
      .then(({ blueprint, sidecar }) => {
        if (!signal.aborted) {
          host.postMessage({ type: "open", blueprint, sidecar } satisfies PageMessage, [
            blueprint.buffer,
            sidecar.buffer,
          ])
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          fail(0, {
            code: "ASSET",
            message: error instanceof Error ? error.message : String(error),
          })
        }
      })
    return () => {
      controller.abort()
      host.removeEventListener("message", onMessage)
      host.removeEventListener("error", onError)
      host.terminate()
      worker.current = null
    }
  }, [advanceEvent, deviceLost, fail, load, played, publish, seekTo, send, showEvent, source])

  useLayoutEffect(() => {
    if (!player || view.status.kind !== "running" || !view.playing || view.mode !== "tick") return
    const timer = setInterval(() => {
      const state = clock()
      const target = stage.current
      if (!target || state.pending) return
      const item = consumeTick(state)
      if (!item) {
        const from = state.tick + 1
        if (
          state.status.kind === "running" &&
          state.playing &&
          state.mode === "tick" &&
          from <= state.newest &&
          state.replayFrom === null
        ) {
          state.replayFrom = from
          send({ type: "replay", from, to: Math.min(from + 19, state.newest), detail: false })
        }
        return
      }
      if (item.click) {
        target.apply(item.click.core.delta)
        particles.current?.spawn(item.click.core.effects)
      }
      target.apply(item.frame.core.delta)
      particles.current?.spawn(item.frame.core.effects)
      played(item.tick)
      publish()
    }, 50 / speed)
    return () => clearInterval(timer)
  }, [clock, played, player, publish, send, speed, view.mode, view.playing, view.status.kind])

  const handlePlayer = useCallback(
    (next: PonderPlayer | null) => {
      playerRef.current = next
      stage.current = next ? liveStage(next, source.bounds) : null
      if (cells.current) stage.current?.load(cells.current)
      setPlayer(next)
    },
    [source.bounds],
  )

  const switchMode = () => {
    const state = clock()
    if (state.status.kind !== "running" || state.pending?.kind === "rewind") return
    state.mode = state.mode === "tick" ? "event" : "tick"
    send({ type: "detail", on: state.mode === "event" })
    state.playing = state.mode === "tick"
    seekTo(state.pending && "tick" in state.pending ? state.pending.tick : state.tick)
  }

  const seek = (tick: number, landing?: Landing) => {
    const state = clock()
    if (state.pending?.kind === "rewind") return
    seekTo(seekCursor(state, tick), false, landing)
  }

  const seekEvent = useCallback(
    (time: number, pause: boolean) => {
      const state = clock()
      const current = playerRef.current
      if (pause && state.playing) {
        state.playing = false
        current?.pause()
        publish()
      }
      state.eventFinished = false
      if (current && current.getSnapshot().time !== time) current.seek(time)
    },
    [clock, publish],
  )

  const togglePlaying = () => {
    const state = clock()
    state.playing = !state.playing
    if (!state.playing) playerRef.current?.pause()
    else advanceEvent()
    publish()
  }

  const click = useCallback(
    (actionId: string, half?: DoorHalf) => {
      const state = clock()
      if (state.status.kind !== "running" || state.pending) return
      const messages = clickAtCursor(state, actionId, half)
      const first = messages[0]
      if (messages.length === 2) {
        state.pending = { kind: "rewind", tick: messages[0].tick, click: messages[1] }
        state.replayFrom = null
        playerRef.current?.pause()
        publish()
      }
      send(first)
    },
    [clock, publish, send],
  )

  const reset = () => {
    if (!ready) return
    const state = clock()
    state.pending = { kind: "reset" }
    state.replayFrom = null
    state.eventFinished = false
    state.buffer.clear()
    state.status = { kind: "opening" }
    playerRef.current?.pause()
    setEvent(null)
    send({ type: "reset" })
    publish()
  }

  const finishEvent = useCallback(
    (projection: LiveProjection) => {
      const { tick, core } = projection
      const state = clock()
      if (state.mode !== "event" || state.tick !== tick || state.pending || state.eventFinished) {
        return
      }
      state.eventFinished = true
      particles.current?.spawn(core.entryFrame.effects)
      for (const frame of core.frames) particles.current?.spawn(frame.effects)
      advanceEvent()
    },
    [advanceEvent, clock],
  )

  return {
    ...view,
    status: deviceLost ? { kind: "device-lost" } : view.status,
    playing: !deviceLost && view.playing,
    ready,
    event,
    source: sceneSource,
    stage,
    player,
    snapshot,
    canvas: deviceLost ? null : canvas,
    speed,
    tps,
    particles,
    handlePlayer,
    handleCanvas: setCanvas,
    setSpeed,
    switchMode,
    seek,
    seekEvent,
    togglePlaying,
    click,
    reset,
    finishEvent,
  }
}

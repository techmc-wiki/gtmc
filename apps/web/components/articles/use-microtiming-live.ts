"use client"

import type { LiveProjection, LiveTick, PageMessage, WorkerMessage } from "@gtmc/microtiming/live"
import { type Change, type DoorHalf, LIVE_LEAD, type LiveManifest } from "@gtmc/microtiming/wire"
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { type LiveStage, liveStage, liveStageSource } from "@/lib/ponder/live-stage"
import type { PonderPlayer } from "@/lib/ponder/render/player"
import type { PonderSceneSource } from "@/lib/ponder/render/source"

import { loadLiveWorkerObjects } from "./microtiming-live-loader"
import type { MicrotimingParticleHandle } from "./microtiming-particle-overlay"
import type { PlaybackSpeed } from "./use-microtiming-session"

type Mode = "tick" | "event"
type Ready = Extract<WorkerMessage, { type: "ready" }>
type Failure = { kind: "failed"; code: string; message: string; tick: number }
type Status = { kind: "opening" } | { kind: "running" } | Failure
type Landing = "start" | "end"
type BufferedTick = Extract<WorkerMessage, { type: "ticks" }>["items"][number]
type EventTick = NonNullable<BufferedTick["detail"]> & { landing?: Landing }

export type LiveClock = {
  status: Status
  playing: boolean
  mode: Mode
  tick: number
  oldest: number
  newest: number
  /** The worker stopped at `newest` because the world froze; it resumes on a click. */
  waiting: boolean
  history: boolean
  buffer: Map<number, BufferedTick>
}

export function consumeTick(clock: LiveClock): LiveTick | undefined {
  if (clock.status.kind !== "running" || !clock.playing || clock.mode !== "tick") return
  const item = clock.buffer.get(clock.tick + 1)
  if (!item) return
  clock.buffer.delete(item.tick)
  clock.tick = item.tick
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

const initialClock = (): LiveClock => ({
  status: { kind: "opening" },
  playing: true,
  mode: "tick",
  tick: 0,
  oldest: 0,
  newest: 0,
  waiting: false,
  history: false,
  buffer: new Map(),
})

type LiveView = Omit<LiveClock, "buffer"> & { target: number | null }

export interface LiveSession extends LiveView {
  ready: Ready | null
  event: EventTick | null
  source: PonderSceneSource | null
  stage: RefObject<LiveStage | null>
  player: PonderPlayer | null
  canvas: HTMLCanvasElement | null
  speed: PlaybackSpeed
  tps: number | null
  particles: RefObject<MicrotimingParticleHandle | null>
  handlePlayer: (player: PonderPlayer | null) => void
  handleCanvas: (canvas: HTMLCanvasElement | null) => void
  setSpeed: (speed: PlaybackSpeed) => void
  switchMode: () => void
  seek: (tick: number, landing?: Landing) => void
  togglePlaying: () => void
  click: (actionId: string, half?: DoorHalf) => void
  reset: () => void
  finishEvent: (projection: LiveProjection) => void
}

export function useMicrotimingLive(root: string, manifest: LiveManifest): LiveSession {
  const clockRef = useRef<LiveClock | null>(null)
  const clock = useCallback(() => (clockRef.current ??= initialClock()), [])
  const worker = useRef<Worker | null>(null)
  const stage = useRef<LiveStage | null>(null)
  const playerRef = useRef<PonderPlayer | null>(null)
  const [player, setPlayer] = useState<PonderPlayer | null>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [ready, setReady] = useState<Ready | null>(null)
  const [speed, setSpeed] = useState<PlaybackSpeed>(1)
  // Event mode plays each tick as a Ponder scene; tick mode paces its own clock by `speed`.
  useEffect(() => player?.setSpeed(speed), [player, speed])
  const [tps, setTps] = useState<number | null>(null)
  const [event, setEvent] = useState<EventTick | null>(null)
  const [view, setView] = useState<LiveView>(() => ({
    status: { kind: "opening" },
    playing: true,
    mode: "tick",
    tick: 0,
    oldest: 0,
    newest: 0,
    waiting: false,
    history: false,
    target: null,
  }))
  const particles = useRef<MicrotimingParticleHandle>(null)
  const cells = useRef<Change[] | null>(null)
  const pending = useRef<
    | { kind: "seek"; tick: number }
    | { kind: "event"; tick: number; cells: Change[] | null; landing?: Landing }
    | { kind: "rewind"; tick: number; click: ClickMessage }
    | { kind: "reset" }
    | null
  >(null)
  const replayFrom = useRef<number | null>(null)
  const acknowledged = useRef(0)
  const eventFinished = useRef(false)
  const source = useMemo(
    () => (ready ? liveStageSource(root, ready.cells, ready.bounds) : null),
    [ready, root],
  )

  const publish = useCallback(() => {
    const { status, playing, mode, tick, oldest, newest, waiting, history } = clock()
    const request = pending.current
    const target = request && "tick" in request ? request.tick : null
    setView({ status, playing, mode, tick, oldest, newest, waiting, history, target })
  }, [clock])

  const send = useCallback((message: PageMessage) => {
    worker.current?.postMessage(message)
  }, [])

  const played = useCallback(
    (tick: number) => {
      if (tick <= acknowledged.current) return
      acknowledged.current = tick
      send({ type: "played", tick })
    },
    [send],
  )

  const load = useCallback((snapshot: Change[]) => {
    cells.current = snapshot
    stage.current?.load(snapshot)
    particles.current?.clear()
  }, [])

  const fail = useCallback(
    (error: Omit<Failure, "kind">) => {
      const state = clock()
      state.status = { kind: "failed", ...error }
      state.playing = false
      pending.current = null
      replayFrom.current = null
      playerRef.current?.pause()
      publish()
    },
    [clock, publish],
  )

  const showEvent = useCallback(
    (detail: EventTick) => {
      const state = clock()
      state.tick = detail.projection.tick
      pending.current = null
      for (const buffered of state.buffer.keys()) {
        if (buffered <= state.tick) state.buffer.delete(buffered)
      }
      setEvent(detail)
      publish()
    },
    [clock, publish],
  )

  const seekTo = useCallback(
    (tick: number, continuing = false, landing?: Landing) => {
      const state = clock()
      replayFrom.current = null
      playerRef.current?.pause()
      eventFinished.current = false
      if (!continuing) particles.current?.clear()
      if (state.mode === "event" && tick > state.oldest) {
        const detail = state.buffer.get(tick)?.detail
        if (detail) {
          showEvent({ ...detail, landing })
          return
        }
        pending.current = { kind: "event", tick, cells: null, landing }
        send({ type: "snapshot", tick: tick - 1 })
        send({ type: "replay", from: tick, to: tick, detail: true })
      } else {
        pending.current = { kind: "seek", tick }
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
      pending.current ||
      !eventFinished.current
    ) {
      return
    }
    if (state.tick < state.newest) seekTo(Math.max(state.tick + 1, state.oldest + 1), true)
  }, [clock, seekTo])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const host = new Worker(new URL("../../lib/microtiming/live.worker.ts", import.meta.url), {
      type: "module",
    })
    worker.current = host
    const onError = (error: ErrorEvent) =>
      fail({ code: "WORKER", message: error.message, tick: clock().tick })
    const onMessage = ({ data }: MessageEvent<WorkerMessage>) => {
      const state = clock()
      const request = pending.current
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
            (data.request === "replay" && replayFrom.current === data.tick)
          ) {
            seekTo(state.oldest)
          }
          break
        case "failed":
          fail({ code: data.code, message: data.message, tick: data.tick })
          break
        case "snapshot":
          if (request?.kind === "event" && data.tick === request.tick - 1) {
            request.cells = data.cells
          } else if (request?.kind === "seek" && data.tick === request.tick) {
            state.tick = data.tick
            state.history = data.tick < state.newest - LIVE_LEAD
            pending.current = null
            load(data.cells)
            for (const buffered of state.buffer.keys()) {
              if (buffered <= state.tick) state.buffer.delete(buffered)
            }
            played(state.tick)
            eventFinished.current = state.mode === "event"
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
          } else if (replayFrom.current === data.from) {
            replayFrom.current = null
            for (const item of data.items) {
              if (item.tick > state.tick) state.buffer.set(item.tick, item)
            }
          }
          break
        case "rewound":
          if (request?.kind !== "rewind") break
          pending.current = null
          state.newest = data.tick
          acknowledged.current = data.tick
          load(data.cells)
          publish()
          send(request.click)
          send({ type: "played", tick: data.tick })
          if (state.mode === "event") seekTo(data.tick)
          break
        case "reset":
          pending.current = null
          state.status = { kind: "running" }
          state.tick = state.oldest = state.newest = acknowledged.current = 0
          eventFinished.current = state.mode === "event"
          if (eventFinished.current) send({ type: "detail", on: true })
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
    void loadLiveWorkerObjects(root, manifest, signal)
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
          fail({
            code: "ASSET",
            message: error instanceof Error ? error.message : String(error),
            tick: 0,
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
  }, [advanceEvent, clock, fail, load, manifest, played, publish, root, seekTo, send, showEvent])

  useEffect(() => {
    if (!player || view.status.kind !== "running" || !view.playing || view.mode !== "tick") return
    const timer = setInterval(() => {
      const state = clock()
      const target = stage.current
      if (!target || pending.current) return
      const item = consumeTick(state)
      if (!item) {
        const from = state.tick + 1
        if (
          state.status.kind === "running" &&
          state.playing &&
          state.mode === "tick" &&
          from <= state.newest &&
          replayFrom.current === null
        ) {
          replayFrom.current = from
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
      if (item.tick >= state.newest - LIVE_LEAD) state.history = false
      played(item.tick)
      publish()
    }, 50 / speed)
    return () => clearInterval(timer)
  }, [clock, played, player, publish, send, speed, view.mode, view.playing, view.status.kind])

  const handlePlayer = useCallback(
    (next: PonderPlayer | null) => {
      playerRef.current = next
      stage.current = next ? liveStage(next, manifest.bounds) : null
      if (cells.current) stage.current?.load(cells.current)
      setPlayer(next)
    },
    [manifest],
  )

  const switchMode = () => {
    const state = clock()
    if (state.status.kind !== "running" || pending.current?.kind === "rewind") return
    state.mode = state.mode === "tick" ? "event" : "tick"
    send({ type: "detail", on: state.mode === "event" })
    state.playing = state.mode === "tick"
    seekTo(pending.current && "tick" in pending.current ? pending.current.tick : state.tick)
  }

  const seek = (tick: number, landing?: Landing) => {
    if (pending.current?.kind === "rewind") return
    const state = clock()
    state.playing = false
    state.history = tick < state.newest - LIVE_LEAD
    seekTo(Math.max(state.oldest, Math.min(state.newest, tick)), false, landing)
  }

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
      if (state.status.kind !== "running" || pending.current) return
      const messages = clickAtCursor(state, actionId, half)
      const first = messages[0]
      if (messages.length === 2) {
        pending.current = { kind: "rewind", tick: messages[0].tick, click: messages[1] }
        replayFrom.current = null
        playerRef.current?.pause()
        publish()
      }
      send(first)
    },
    [clock, publish, send],
  )

  const reset = () => {
    if (!ready) return
    pending.current = { kind: "reset" }
    replayFrom.current = null
    eventFinished.current = false
    const state = clock()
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
      if (
        state.mode !== "event" ||
        state.tick !== tick ||
        pending.current ||
        eventFinished.current
      ) {
        return
      }
      eventFinished.current = true
      particles.current?.spawn(core.entryFrame.effects)
      for (const frame of core.frames) particles.current?.spawn(frame.effects)
      if (tick >= state.newest - LIVE_LEAD) state.history = false
      played(tick)
      advanceEvent()
    },
    [advanceEvent, clock, played],
  )

  return {
    ...view,
    ready,
    event,
    source,
    stage,
    player,
    canvas,
    speed,
    tps,
    particles,
    handlePlayer,
    handleCanvas: setCanvas,
    setSpeed,
    switchMode,
    seek,
    togglePlaying,
    click,
    reset,
    finishEvent,
  }
}

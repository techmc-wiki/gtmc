import { eventFrames, type CoreHalf, type PlayMode } from "@gtmc/microtiming/ponder"
import type { Core, Sha, Step, TraceViewFrame } from "@gtmc/microtiming/wire"

import type { NodePolicy } from "./graph"
import { visibleStepIndices, type LogFilter } from "./log"

/** One fetched branch run: its core, ordered steps, and typed trace view. */
export interface RunData {
  readonly branchId: Sha
  readonly half: CoreHalf
  readonly core: Core
  readonly steps: readonly Step[]
  readonly view: readonly TraceViewFrame[]
}

/** A run with the log filter its event pacing was built for. */
export interface ActiveRun extends RunData {
  readonly filter: LogFilter
  /** Steps the filter shows; event mode dwells only on these. */
  readonly paced: ReadonlySet<number>
  /** Scene time of each step in event mode, from `eventFrames`. */
  readonly frames: readonly number[]
}

/** Paces a run's event mode to the steps the log filter shows. */
export function paceRun(run: RunData, filter: LogFilter, lang: "zh" | "en"): ActiveRun {
  const paced = visibleStepIndices(run.view, run.steps, filter, lang)
  return { ...run, filter, paced, frames: eventFrames(run.steps, paced) }
}

/** A run the reader pinned in the trace stack, loaded on demand. */
export interface PinnedRun {
  readonly id: string
  readonly label: string
  readonly mode: PlayMode
  /** Manifest input that started the run; null for automatic and random edges. */
  readonly action: string | null
  readonly status: "loading" | "ready" | "failed"
  readonly run: RunData | null
  readonly error: string | null
}

/** One walked edge: the branch that played, the node it ended at and its reader-facing name. */
export interface TrailEdge {
  /** Unique per walk, so the route can key on it. */
  readonly id: string
  readonly to: Sha
  readonly branchId: Sha
  /** Edge name, already localised. */
  readonly label: string
}

/**
 * What the scene is doing at `PlaybackState.nodeId`.
 *
 * `attempt` identifies one scene build: completion events for an older attempt
 * are ignored, so a reset or a fast second edge cannot let a late build win.
 */
export type RunProgress =
  | { readonly kind: "idle" }
  | { readonly kind: "building"; readonly attempt: number; readonly edge: TrailEdge }
  | {
      readonly kind: "playing"
      readonly attempt: number
      readonly edge: TrailEdge
      readonly run: ActiveRun
    }
  | {
      readonly kind: "resting"
      readonly attempt: number
      readonly edge: TrailEdge
      readonly run: ActiveRun
    }
  | {
      readonly kind: "failed"
      readonly attempt: number
      readonly edge: TrailEdge
      readonly error: string
    }

/**
 * The graph run: where the walk stands, how it got there, and what its scene is
 * doing. Everything the player shows about the graph is derived from this.
 */
export interface PlaybackState {
  readonly nodeId: Sha
  readonly mode: PlayMode
  readonly trail: readonly TrailEdge[]
  readonly run: RunProgress
  /** The last run that reached the player; the log keeps it after a reset. */
  readonly lastRun: ActiveRun | null
}

export type PlaybackEvent =
  | {
      readonly type: "begin"
      readonly edge: TrailEdge
      readonly mode: PlayMode
      readonly attempt: number
    }
  | { readonly type: "built"; readonly attempt: number; readonly run: ActiveRun }
  | { readonly type: "failed"; readonly attempt: number; readonly error: string }
  /** The scene reached its last tick; idempotent, so repeated finishes are free. */
  | { readonly type: "ended"; readonly attempt: number }
  /** Rebuild the current edge's scene for the other time granularity. */
  | { readonly type: "rebuild"; readonly mode: PlayMode; readonly attempt: number }
  /** Jump straight to a node's resting snapshot; the walked trail is dropped. */
  | { readonly type: "goto"; readonly node: Sha }
  | { readonly type: "reset"; readonly root: Sha }

export function initialPlayback(root: Sha, mode: PlayMode = "tick"): PlaybackState {
  return { nodeId: root, mode, trail: [], run: { kind: "idle" }, lastRun: null }
}

export function reduce(state: PlaybackState, event: PlaybackEvent): PlaybackState {
  switch (event.type) {
    case "begin":
      return {
        ...state,
        nodeId: event.edge.to,
        mode: event.mode,
        trail: [...state.trail, event.edge],
        run: { kind: "building", attempt: event.attempt, edge: event.edge },
      }
    case "built": {
      const { run } = state
      if (run.kind !== "building" || run.attempt !== event.attempt) return state
      return {
        ...state,
        lastRun: event.run,
        run: { kind: "playing", attempt: event.attempt, edge: run.edge, run: event.run },
      }
    }
    case "failed": {
      const { run } = state
      if (run.kind !== "building" || run.attempt !== event.attempt) return state
      return {
        ...state,
        run: { kind: "failed", attempt: event.attempt, edge: run.edge, error: event.error },
      }
    }
    case "ended": {
      const { run } = state
      if (run.kind !== "playing" || run.attempt !== event.attempt) return state
      return {
        ...state,
        run: { kind: "resting", attempt: event.attempt, edge: run.edge, run: run.run },
      }
    }
    case "rebuild":
      return {
        ...state,
        mode: event.mode,
        run:
          state.run.kind === "playing" || state.run.kind === "resting"
            ? { kind: "building", attempt: event.attempt, edge: state.run.edge }
            : state.run,
      }
    case "goto":
      // The node's own resting snapshot: no run and no history, but the log keeps its last run.
      return {
        ...state,
        nodeId: event.node,
        trail: [],
        run: { kind: "idle" },
        lastRun: state.lastRun,
      }
    case "reset":
      return { ...state, nodeId: event.root, trail: [], run: { kind: "idle" } }
  }
}

/** What the reader may do at the resting node, in the view's terms. */
export type Phase = "waiting" | "playing" | "finished" | "failed"

export function phaseOf(run: RunProgress, policy: NodePolicy | null): Phase {
  switch (run.kind) {
    case "idle":
      return policy?.kind === "stop" ? "finished" : "waiting"
    case "building":
    case "playing":
      return "playing"
    case "resting":
      if (policy?.kind === "next" || policy?.kind === "random") return "playing"
      return policy?.kind === "stop" ? "finished" : "waiting"
    case "failed":
      return "failed"
  }
}

/** The run the player is showing right now; null at the idle scene. */
export function liveRun(state: PlaybackState): ActiveRun | null {
  return state.run.kind === "playing" || state.run.kind === "resting" ? state.run.run : null
}

/** The run the player shows: the live one, else the last one that reached it. */
export function shownRun(state: PlaybackState): ActiveRun | null {
  return liveRun(state) ?? state.lastRun
}

/** The error that stopped the current edge, if any. */
export function failureOf(state: PlaybackState): string | null {
  return state.run.kind === "failed" ? state.run.error : null
}

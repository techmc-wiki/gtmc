import type { ErrorCode } from "../errors"
import type { Change, Core, DoorHalf, QueueSeed, Step, TraceViewFrame } from "../wire"
import type { ActionInput, SimContext } from "../world/world"
import type { LiveTick } from "./session"

export type LiveProjection = {
  tick: number
  core: Core
  steps: Step[]
  view: TraceViewFrame[]
}

type LiveDetail = { projection: LiveProjection; queueSeed: QueueSeed; cells: Change[] }

/**
 * Ticks the worker holds, and whether it stopped at `newest` because the world froze:
 * it computes nothing more until a click.
 */
export type WorkerWindow = { oldest: number; newest: number; waiting: boolean }

export type PageMessage =
  | { type: "open"; blueprint: Uint8Array; sidecar: Uint8Array }
  | { type: "played"; tick: number }
  | { type: "click"; actionId: string; half?: DoorHalf }
  | { type: "detail"; on: boolean }
  | { type: "replay"; from: number; to: number; detail: boolean }
  | { type: "snapshot"; tick: number }
  | { type: "rewind"; tick: number }
  | { type: "reset" }

export type WorkerMessage =
  | { type: "ready"; cells: Change[]; bounds: SimContext["bounds"]; actions: ActionInput[] }
  | { type: "ticks"; items: (LiveTick & { detail?: LiveDetail })[] }
  | { type: "replayed"; detail: false; from: number; items: LiveTick[] }
  | {
      type: "replayed"
      detail: true
      from: number
      queueSeed: QueueSeed
      projections: LiveProjection[]
    }
  | { type: "snapshot"; tick: number; cells: Change[] }
  | { type: "rewound"; tick: number; cells: Change[] }
  | { type: "reset"; cells: Change[] }
  | { type: "expired"; request: "snapshot" | "replay" | "rewind"; tick: number }
  | ({ type: "window" } & WorkerWindow)
  | { type: "stats"; tps: number }
  | { type: "failed"; code: ErrorCode; message: string; tick: number; details: SimErrorDetails }

type SimErrorDetails = Record<string, unknown>

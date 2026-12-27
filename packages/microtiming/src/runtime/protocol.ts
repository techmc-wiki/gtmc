import type { SimFailure } from "../errors"
import type { InitResult } from "../graph/init"
import type { LocalGraph } from "../ponder/publication"

/** Requests of the simulation worker, with what each one answers. */
export type RuntimeCalls = {
  /** Finds the clickable blocks and writes a starting interaction file. */
  init: { params: { blueprint: Uint8Array }; result: InitResult }
  /** Parses the interaction file without simulating. */
  validate: { params: { sidecar: Uint8Array }; result: { mode: "graph" | "live" } }
  /** Simulates every branch of a graph interaction file. */
  simulate: { params: { blueprint: Uint8Array; sidecar: Uint8Array }; result: Simulated }
}

/** `summary` is the author overview, also printed by the `summary` command. */
export type Simulated = { graph: LocalGraph; summary: string }

export type RuntimeMethod = keyof RuntimeCalls

export type RuntimeRequest = {
  [M in RuntimeMethod]: { id: number; method: M; params: RuntimeCalls[M]["params"] }
}[RuntimeMethod]

/** An author's mistake is an answer; a bug surfaces through the worker's `error` event. */
export type RuntimeAnswer<M extends RuntimeMethod = RuntimeMethod> =
  | { result: RuntimeCalls[M]["result"] }
  | { failure: SimFailure }

/** Answers come in request order. */
export type RuntimeResponse = { id: number; answer: RuntimeAnswer }

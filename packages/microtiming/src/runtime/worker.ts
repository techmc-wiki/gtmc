/* eslint-disable unicorn/require-post-message-target-origin -- Dedicated workers have no target origin. */

import { projectGraph } from "../artifacts/project"
import { failureOf, SimError } from "../errors"
import { initSidecar } from "../graph/init"
import { loadGraph } from "../graph/load"
import { preview } from "../graph/preview"
import { formatSummary } from "../graph/summary"
import { parseGraphSidecar, parseSidecar } from "../import/sidecar"
import type { RunPayload } from "../ponder/publication"
import type {
  RuntimeCalls,
  RuntimeMethod,
  RuntimeRequest,
  RuntimeResponse,
  Simulated,
} from "./protocol"

/** The raw events are most of the data and no player reads them: do not copy them to the page. */
function played({ core, steps, view }: RunPayload): RunPayload {
  return { core, steps, view }
}

function simulate({
  blueprint: bytes,
  sidecar: json,
}: RuntimeCalls["simulate"]["params"]): Simulated {
  const sidecar = parseGraphSidecar(json)
  const { blueprint, graph } = loadGraph(bytes, sidecar)
  const { manifest, snapshots, runs } = projectGraph(graph, { sidecar, blueprint })
  const payloads = new Map(
    Array.from(runs, ([id, { lower, upper }]) => [
      id,
      { lower: played(lower), upper: upper && played(upper) },
    ]),
  )
  return { graph: { manifest, snapshots, runs: payloads }, summary: formatSummary(graph) }
}

function resultOf(request: RuntimeRequest): RuntimeCalls[RuntimeMethod]["result"] {
  switch (request.method) {
    case "preview":
      return preview(request.params.blueprint)
    case "init":
      return initSidecar(request.params.blueprint, request.params.bounds)
    case "validate": {
      const { mode, placementOffset, bounds } = parseSidecar(request.params.sidecar)
      return mode === "live" ? { mode, placementOffset, bounds } : { mode }
    }
    case "simulate":
      return simulate(request.params)
  }
}

/** Serves `RuntimeCalls` in a dedicated worker. To cancel a call, terminate the worker. */
export function startRuntime(scope: {
  postMessage(message: RuntimeResponse): void
  onmessage: ((event: Omit<MessageEvent, "data"> & { data: RuntimeRequest }) => void) | null
}): void {
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- This scope has one message handler.
  scope.onmessage = ({ data }) => {
    try {
      scope.postMessage({ id: data.id, answer: { result: resultOf(data) } })
    } catch (error) {
      if (!(error instanceof SimError)) throw error
      scope.postMessage({ id: data.id, answer: { failure: failureOf(error) } })
    }
  }
}

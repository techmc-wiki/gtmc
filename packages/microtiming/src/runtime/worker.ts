/* eslint-disable unicorn/require-post-message-target-origin -- Dedicated workers have no target origin. */

import { projectGraph } from "../artifacts/project"
import { failureOf, SimError } from "../errors"
import { initSidecar } from "../graph/init"
import { loadGraph } from "../graph/load"
import { preview } from "../graph/preview"
import { formatSummary } from "../graph/summary"
import { decodeLitematic } from "../import/litematic"
import { parseGraphSidecar, parseSidecar } from "../import/sidecar"
import { prepareLive } from "../live/context"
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

function openLive({
  blueprint,
  sidecar: json,
}: RuntimeCalls["openLive"]["params"]): RuntimeCalls["openLive"]["result"] {
  const sidecar = parseSidecar(json)
  prepareLive(decodeLitematic(blueprint), sidecar)
  const { placementOffset, bounds } = sidecar
  return { placementOffset, bounds }
}

function resultOf(request: RuntimeRequest): RuntimeCalls[RuntimeMethod]["result"] {
  switch (request.method) {
    case "preview":
      return preview(request.params.blueprint)
    case "init": {
      const { blueprint, bounds, placementOffset } = request.params
      return initSidecar(blueprint, bounds, placementOffset)
    }
    case "validate":
      return { mode: parseSidecar(request.params.sidecar).mode }
    case "openLive":
      return openLive(request.params)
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

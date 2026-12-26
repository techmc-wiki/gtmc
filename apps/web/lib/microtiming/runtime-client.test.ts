import type { RuntimeRequest, RuntimeResponse } from "@gtmc/microtiming/runtime"
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test"

import { RuntimeClient } from "./runtime-client"

class FakeWorker extends EventTarget {
  static all: FakeWorker[] = []
  requests: RuntimeRequest[] = []
  terminate = vi.fn()
  constructor() {
    super()
    FakeWorker.all.push(this)
  }
  postMessage(request: RuntimeRequest) {
    this.requests.push(request)
  }
  answer(index: number, mode: "graph" | "live") {
    const data: RuntimeResponse = { id: this.requests[index]!.id, answer: { result: { mode } } }
    this.dispatchEvent(new MessageEvent("message", { data }))
  }
  crash(message: string) {
    this.dispatchEvent(Object.assign(new Event("error"), { message }))
  }
}

const sidecar = new Uint8Array()

beforeEach(() => {
  FakeWorker.all = []
  vi.stubGlobal("Worker", FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

it("gives each caller its own answer from one warm worker", async () => {
  const client = new RuntimeClient()
  const first = client.call("validate", { sidecar })
  const second = client.call("validate", { sidecar })
  FakeWorker.all[0]!.answer(0, "graph")
  FakeWorker.all[0]!.answer(1, "live")
  expect(await first).toEqual({ result: { mode: "graph" } })
  expect(await second).toEqual({ result: { mode: "live" } })
  expect(FakeWorker.all).toHaveLength(1)
})

it("cancels every unanswered call and serves the next one from a new worker", async () => {
  const client = new RuntimeClient()
  const calls = [client.call("validate", { sidecar }), client.call("validate", { sidecar })]
  client.cancel()
  const outcomes = await Promise.allSettled(calls)
  expect(outcomes).toMatchObject([
    { status: "rejected", reason: { name: "AbortError" } },
    { status: "rejected", reason: { name: "AbortError" } },
  ])
  const [old] = FakeWorker.all
  expect(old!.terminate).toHaveBeenCalledOnce()

  const next = client.call("validate", { sidecar })
  old!.answer(0, "live")
  old!.crash("late")
  FakeWorker.all[1]!.answer(0, "graph")
  expect(await next).toEqual({ result: { mode: "graph" } })
})

it("rejects with the crash and recovers on the next call", async () => {
  const client = new RuntimeClient()
  const call = client.call("validate", { sidecar })
  FakeWorker.all[0]!.crash("out of memory")
  await expect(call).rejects.toThrow("out of memory")
  const next = client.call("validate", { sidecar })
  FakeWorker.all[1]!.answer(0, "graph")
  expect(await next).toEqual({ result: { mode: "graph" } })
})

import {
  type RuntimeAnswer,
  type RuntimeRequest,
  type Simulated,
  startRuntime,
} from "@gtmc/microtiming/runtime"
import { expect, it, vi } from "vite-plus/test"

import { PlaygroundSession, type PlaygroundState } from "@/lib/microtiming/playground"
import { RuntimeClient } from "@/lib/microtiming/runtime-client"

const schematic = new File([new Uint8Array([1, 2])], "Clock.LITEMATIC")
const init = { sidecar: '{"explore":{}}\n', actions: [], skipped: [] }
const graph = { result: { mode: "graph" } } as const
// A 5×2×1 Litematic with a lever on stone at x=0 and unsupported lava at x=4.
const blueprint = Buffer.from(
  "H4sIAAAAAAAC/22PwU7DMBBEJ03SuKYtQuJDeuaI4FgU0Yq7lWyKVdeu7KWU/gF/jRMljUDsZeV5s7seCaQo3sgH7SyAaYr7tbZUedXwk2J1RYtvCbEmVnVUBbIXdSAUjT7zhydIFK+0i8YgMfGraC1d0ByFFMk5Lo5nkq++X9oeR7KNvlDP855Pep5ghrtH46r9hhVTqQwxk4wkG44vDsNHH5T2GOTbUQ7sLF3BcgRGnZSELL07kmdNQSA3dCKDZIX/NrXQ/5nIGlUR8sY45wWm8aXtDrl1nt8FiqP7JE91NCgTCJjjZswTuohdLZMZ5ltt6Nmybje3Idv0Jdk6buyGtrraD0D8Msb6AUaSUFnFAQAA",
  "base64",
)
const bounded = JSON.stringify({
  bounds: { min: [-2, -1, -2], max: [3, 4, 2] },
  defaultRoot: "cold",
  actions: { toggle: { type: "lever", at: [0, 1, 0] } },
  explore: {},
})

function run(request: RuntimeRequest): RuntimeAnswer {
  let answer!: RuntimeAnswer
  const scope: Parameters<typeof startRuntime>[0] = {
    onmessage: null,
    postMessage(message) {
      answer = message.answer
    },
  }
  startRuntime(scope)
  scope.onmessage!(new MessageEvent("message", { data: request }))
  return answer
}

function simulateLever(): Simulated {
  const answer = run({
    id: 1,
    method: "simulate",
    params: { blueprint, sidecar: new TextEncoder().encode(bounded) },
  })
  if ("failure" in answer) throw new Error(answer.failure.message)
  if (!("graph" in answer.result)) throw new Error("Expected a simulated graph")
  return answer.result
}

const output = simulateLever()
const failure = {
  code: "E_INTERACTION_SCHEMA",
  message: "unknown field",
  details: { pointer: "/rules" },
} as const

function setup() {
  const client = new RuntimeClient()
  const call = vi.spyOn(client, "call").mockRejectedValue(new Error("unexpected request"))
  const cancel = vi.spyOn(client, "cancel")
  return { session: new PlaygroundSession(client), call, cancel }
}

it("validates generated JSON before offering a manual build and removes old output on rebuild", async () => {
  const { session, call } = setup()
  const phases: PlaygroundState["phase"][] = []
  const unsubscribe = session.subscribe(() => phases.push(session.getSnapshot().phase))
  call.mockResolvedValueOnce({ result: init }).mockResolvedValueOnce(graph)
  await session.load([schematic])
  const input = { name: schematic.name, sidecar: init.sidecar, init }
  expect(session.getSnapshot()).toEqual({ phase: "ready", input })
  const sidecar = new TextEncoder().encode(init.sidecar)
  expect(call.mock.calls).toEqual([
    ["init", { blueprint: new Uint8Array([1, 2]) }],
    ["validate", { sidecar }],
  ])

  call.mockResolvedValueOnce({ result: output }).mockResolvedValueOnce({ failure })
  await session.build()
  expect(session.getSnapshot()).toEqual({ phase: "built", input, output })
  expect(phases).toEqual(["loading", "ready", "building", "built"])
  unsubscribe()
  const rebuild = session.build()
  expect(session.getSnapshot()).toEqual({ phase: "building", input })
  await rebuild
  expect(session.getSnapshot()).toEqual({ phase: "ready", input, problem: failure })
  expect(phases.at(-1)).toBe("built")

  call.mockResolvedValueOnce({ result: output })
  await session.build()
  expect(session.getSnapshot()).toEqual({ phase: "built", input, output })
  await session.load([])
  expect(session.getSnapshot()).toEqual({ phase: "idle", problem: "files" })
})

it.each([true, false])(
  "keeps the supplied interaction bytes (sidecar first: %s)",
  async (first) => {
    const { session, call } = setup()
    const text = '{ "actions": {} }\r\n'
    const sidecar = new TextEncoder().encode(`\uFEFF${text}`)
    const custom = new File([sidecar], "custom.interaction.json")
    call.mockResolvedValueOnce(graph).mockResolvedValueOnce({ result: output })
    await session.load(first ? [custom, schematic] : [schematic, custom])
    const input = { name: schematic.name, init: null, sidecar: text }
    expect(session.getSnapshot()).toEqual({ phase: "ready", input })
    expect(call.mock.calls).toEqual([["validate", { sidecar }]])
    await session.build()
    expect(session.getSnapshot()).toEqual({ phase: "built", input, output })
    expect(call).toHaveBeenCalledWith("simulate", { blueprint: new Uint8Array([1, 2]), sidecar })
  },
)

it("builds with supplied bounds that exclude an unsupported block", async ({ onTestFinished }) => {
  class InlineWorker extends EventTarget {
    postMessage(request: RuntimeRequest) {
      const data = { id: request.id, answer: run(request) }
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data })))
    }
  }
  vi.stubGlobal("Worker", InlineWorker)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const session = new PlaygroundSession()
  const file = new File([blueprint], "stone-and-lava.litematic")
  await session.load([file])
  expect(session.getSnapshot().problem).toMatchObject({ code: "E_UNSUPPORTED_MECHANISM" })

  await session.load([file, new File([bounded], "lever.interaction.json")])
  expect(session.getSnapshot()).toEqual({
    phase: "ready",
    input: { name: file.name, init: null, sidecar: bounded },
  })
  await session.build()
  expect(session.getSnapshot().output?.summary).toContain("toggle -> cold.toggle")
})

it.each(
  [
    ["clock.interaction.json"],
    ["clock.litematic.gz"],
    ["a.litematic", "b.litematic"],
    ["a.litematic", "a.json"],
    ["a.litematic", "a.interaction.json", "b.interaction.json"],
  ].map((names) => ({ names })),
)("rejects $names before reading any file", async ({ names }) => {
  const { session, call } = setup()
  const files = names.map((name) => new File([], name))
  const reads = files.map((file) => vi.spyOn(file, "arrayBuffer"))
  await session.load(files)
  expect(session.getSnapshot()).toEqual({ phase: "idle", problem: "files" })
  for (const read of reads) expect(read).not.toHaveBeenCalled()
  expect(call).not.toHaveBeenCalled()
})

it("checks both byte limits before reading either file and accepts their exact boundaries", async () => {
  const { session, call } = setup()
  const file = new File([], "clock.litematic")
  const custom = new File([], "clock.interaction.json")
  const fileRead = vi.spyOn(file, "arrayBuffer")
  const customRead = vi.spyOn(custom, "arrayBuffer")
  const fileLimit = 4 * 1024 * 1024
  const customLimit = 128 * 1024
  const fileSize = vi.spyOn(file, "size", "get").mockReturnValue(fileLimit + 1)
  const customSize = vi.spyOn(custom, "size", "get").mockReturnValue(customLimit)
  await session.load([file, custom])
  expect(session.getSnapshot().problem).toBe("tooLarge")
  fileSize.mockReturnValue(fileLimit)
  customSize.mockReturnValue(customLimit + 1)
  await session.load([custom, file])
  expect(session.getSnapshot().problem).toBe("tooLarge")
  expect(fileRead).not.toHaveBeenCalled()
  expect(customRead).not.toHaveBeenCalled()
  customSize.mockReturnValue(customLimit)
  call.mockResolvedValueOnce(graph)
  await session.load([file, custom])
  expect(session.getSnapshot().phase).toBe("ready")
})

it("distinguishes read errors, worker crashes and author errors", async () => {
  const { session, call } = setup()
  const custom = new File([], "test.interaction.json")
  vi.spyOn(custom, "arrayBuffer").mockRejectedValueOnce(new Error("unreadable"))
  await session.load([schematic, custom])
  expect(session.getSnapshot()).toEqual({ phase: "idle", problem: "read" })
  expect(call).not.toHaveBeenCalled()

  call.mockRejectedValueOnce(new Error("worker crashed")).mockResolvedValueOnce({ failure })
  await session.load([schematic])
  expect(session.getSnapshot().problem).toBe("worker")
  await session.load([schematic])
  expect(session.getSnapshot().problem).toEqual(failure)
  call.mockResolvedValueOnce({ failure })
  await session.load([schematic, custom])
  expect(session.getSnapshot()).toEqual({ phase: "idle", problem: failure })
})

it("opens a live interaction without building and reloads its bytes after transfer", async () => {
  const { session, call } = setup()
  const text = JSON.stringify({
    mode: "live",
    placementOffset: [10, 20, -5],
    bounds: { min: [-2, -1, -2], max: [3, 4, 2] },
  })
  const sidecar = new TextEncoder().encode(text)
  call.mockResolvedValueOnce(run({ id: 1, method: "validate", params: { sidecar } }))
  await session.load([schematic, new File([sidecar], "clock.interaction.json")])
  const snapshot = session.getSnapshot()
  expect(snapshot).toMatchObject({
    phase: "live",
    input: { name: schematic.name, init: null, sidecar: text },
    live: { placementOffset: [10, 20, -5], bounds: { min: [8, 19, -7], max: [13, 24, -3] } },
  })
  await session.build()
  expect(session.getSnapshot()).toBe(snapshot)
  expect(call.mock.calls).toEqual([["validate", { sidecar }]])

  const { live } = snapshot
  if (!live) throw new Error("Missing live source")
  const { signal } = new AbortController()
  const first = await live.load(signal)
  const transferred = structuredClone(first, {
    transfer: [first.blueprint.buffer, first.sidecar.buffer],
  })
  expect(transferred).toEqual({ blueprint: new Uint8Array([1, 2]), sidecar })
  const second = await live.load(signal)
  expect(second).toEqual(transferred)
  expect(second.blueprint.buffer).not.toBe(first.blueprint.buffer)
  expect(second.sidecar.buffer).not.toBe(first.sidecar.buffer)

  call.mockResolvedValueOnce({ result: init }).mockResolvedValueOnce(graph)
  const replacement = session.load([new File([], "next.litematic")])
  expect(session.getSnapshot()).toEqual({ phase: "loading" })
  await replacement
  expect(session.getSnapshot().phase).toBe("ready")
})

it("ignores a file read finishing after cancellation and a read failing after replacement", async () => {
  const { session, call } = setup()
  const old = new File([], "old.litematic")
  const first = Promise.withResolvers<ArrayBuffer>()
  const second = Promise.withResolvers<ArrayBuffer>()
  vi.spyOn(old, "arrayBuffer")
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  const cancelled = session.load([old])
  session.cancel()
  first.resolve(new ArrayBuffer(0))
  await cancelled
  expect(session.getSnapshot()).toEqual({ phase: "idle" })
  expect(call).not.toHaveBeenCalled()

  const replaced = session.load([old])
  call.mockResolvedValueOnce({ result: init }).mockResolvedValueOnce(graph)
  await session.load([schematic])
  second.reject(new Error("late read error"))
  await replaced
  expect(session.getSnapshot().input?.name).toBe(schematic.name)
})

it("does not validate an old init answer after a new file is ready", async () => {
  const { session, call, cancel } = setup()
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<RuntimeAnswer<"init">>()
  call.mockImplementationOnce(() => {
    started.resolve()
    return pending.promise
  })
  const old = session.load([new File([], "old.litematic")])
  await started.promise
  call.mockResolvedValueOnce(graph)
  await session.load([schematic, new File([bounded], "new.interaction.json")])
  expect(cancel).toHaveBeenCalled()
  pending.resolve({ result: init })
  await old
  expect(call.mock.calls.map(([method]) => method)).toEqual(["init", "validate"])
  expect(session.getSnapshot().input?.name).toBe(schematic.name)
})

it("ignores supplied interaction validation that finishes after cancellation", async () => {
  const { session, call } = setup()
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<RuntimeAnswer<"validate">>()
  call.mockImplementationOnce(() => {
    started.resolve()
    return pending.promise
  })
  const loading = session.load([schematic, new File([bounded], "test.interaction.json")])
  await started.promise
  session.cancel()
  pending.resolve(graph)
  await loading
  await session.build()
  expect(session.getSnapshot()).toEqual({ phase: "idle" })
  expect(call.mock.calls.map(([method]) => method)).toEqual(["validate"])
})

it("retains the input across cancellation and worker failure without publishing a late build", async () => {
  const { session, call, cancel } = setup()
  call.mockResolvedValueOnce({ result: init }).mockResolvedValueOnce(graph)
  await session.load([schematic])
  const ready = session.getSnapshot()
  const pending = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  call.mockReturnValueOnce(pending.promise)
  const old = session.build()
  session.cancel()
  expect(cancel).toHaveBeenCalled()
  expect(session.getSnapshot()).toEqual(ready)
  call.mockRejectedValueOnce(new Error("crash")).mockResolvedValueOnce({ result: output })
  await session.build()
  expect(session.getSnapshot()).toEqual({ ...ready, problem: "worker" })
  await session.build()
  pending.resolve({ result: { ...output, summary: "stale" } })
  await old
  expect(session.getSnapshot()).toEqual({ phase: "built", input: ready.input, output })
})

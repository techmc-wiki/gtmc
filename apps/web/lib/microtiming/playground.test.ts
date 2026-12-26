import { addAction, EditError, readConfig } from "@gtmc/microtiming/edit"
import {
  type Preview,
  type RuntimeAnswer,
  type RuntimeRequest,
  type Simulated,
  startRuntime,
} from "@gtmc/microtiming/runtime"
import { expect, it, vi } from "vite-plus/test"

import { PlaygroundSession } from "@/lib/microtiming/playground"
import { RuntimeClient } from "@/lib/microtiming/runtime-client"

const schematic = new File([new Uint8Array([1, 2])], "Clock.LITEMATIC")
const preview: Preview = { bounds: { min: [0, 0, 0], max: [4, 1, 0] }, cells: [], actions: [] }
const init = { sidecar: '{\n  "explore": {}\n}\n', actions: [], skipped: [] }
const blank =
  JSON.stringify(
    { bounds: preview.bounds, defaultRoot: "cold", actions: {}, explore: {} },
    null,
    2,
  ) + "\n"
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
  const runner = new RuntimeClient()
  const call = vi.spyOn(client, "call").mockResolvedValue(graph)
  const simulate = vi.spyOn(runner, "call").mockResolvedValue({ result: output })
  const cancel = vi.spyOn(client, "cancel")
  const cancelRun = vi.spyOn(runner, "cancel")
  const session = new PlaygroundSession(client, runner)
  const doc = () => session.getSnapshot().document!
  async function open() {
    call.mockResolvedValueOnce({ result: preview })
    await session.load([schematic])
  }
  return { session, call, cancel, simulate, cancelRun, doc, open }
}

function checked(session: PlaygroundSession) {
  const { promise, resolve } = Promise.withResolvers<void>()
  const unsubscribe = session.subscribe(() => {
    if (session.getSnapshot().document?.check.status !== "pending") {
      unsubscribe()
      resolve()
    }
  })
  return promise
}

it("opens a blank file without detecting actions or running it, and unsubscribes", async () => {
  const { session, call, open, doc, simulate } = setup()
  const listener = vi.fn()
  const unsubscribe = session.subscribe(listener)
  await open()
  expect(doc()).toMatchObject({
    text: blank,
    canUndo: false,
    canRedo: false,
    check: { status: "valid" },
    discovery: { status: "none" },
    result: null,
  })
  expect(call.mock.calls.map(([method]) => method)).toEqual(["preview", "validate"])
  expect(simulate).not.toHaveBeenCalled()
  expect(listener).toHaveBeenCalled()
  unsubscribe()
  listener.mockClear()
  await session.run()
  expect(doc().result).toMatchObject({ kind: "graph", output })
  expect(listener).not.toHaveBeenCalled()
})

it.each([true, false])("keeps supplied bytes including BOM (sidecar first: %s)", async (first) => {
  const { session, call, simulate, doc } = setup()
  const text = '{ "actions": {} }\r\n'
  const sidecar = new TextEncoder().encode(`\uFEFF${text}`)
  const custom = new File([sidecar], "custom.interaction.json")
  call.mockResolvedValueOnce({ result: preview })
  await session.load(first ? [custom, schematic] : [schematic, custom])
  expect(doc()).toMatchObject({ text, discovery: { status: "none" }, config: { actions: {} } })
  expect(call).toHaveBeenCalledWith("validate", { sidecar })
  await session.run()
  expect(simulate).toHaveBeenCalledWith("simulate", { blueprint: new Uint8Array([1, 2]), sidecar })
})

function inlineWorker() {
  class InlineWorker extends EventTarget {
    postMessage(request: RuntimeRequest) {
      const data = { id: request.id, answer: run(request) }
      queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data })))
    }
  }
  vi.stubGlobal("Worker", InlineWorker)
  return new PlaygroundSession()
}

it("opens unsupported blocks, discovers within edited bounds and runs both generated and supplied actions", async ({
  onTestFinished,
}) => {
  const session = inlineWorker()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const file = new File([blueprint], "stone-and-lava.litematic")
  await session.load([file])
  const original = session.getSnapshot().document!
  await session.discover()
  expect(session.getSnapshot().document!.discovery).toMatchObject({
    status: "failed",
    problem: { code: "E_UNSUPPORTED_MECHANISM" },
  })
  expect(original.text).toBe(
    JSON.stringify(
      { bounds: original.preview.bounds, defaultRoot: "cold", actions: {}, explore: {} },
      null,
      2,
    ) + "\n",
  )
  session.edit((draft) => {
    draft.bounds = readConfig(bounded).bounds
  })
  await session.discover()
  expect(session.getSnapshot().document).toMatchObject({
    discovery: { status: "done", added: 1 },
    config: { actions: { "lever-1": { type: "lever", at: [0, 1, 0] } } },
  })
  await session.run()
  expect(session.getSnapshot().document?.result).toMatchObject({
    kind: "graph",
    output: { summary: expect.stringContaining("lever-1 -> cold.lever-1") },
  })
  await session.load([file, new File([bounded], "lever.interaction.json")])
  expect(session.getSnapshot().document?.key).not.toBe(original.key)
  await session.run()
  expect(session.getSnapshot().document?.result).toMatchObject({
    kind: "graph",
    output: { summary: expect.stringContaining("toggle -> cold.toggle") },
  })
})

it.for(['{"seed":', "[]", '{"seed":1,"seed":2}'])(
  "opens invalid %s, starts over blank, and restores its exact error on undo",
  async (text, { onTestFinished }) => {
    const session = inlineWorker()
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    await session.load([
      new File([blueprint], "bad.litematic"),
      new File([text], "bad.interaction.json"),
    ])
    const original = session.getSnapshot().document!
    expect(original).toMatchObject({
      text,
      config: null,
      canUndo: false,
      check: { status: "failed" },
    })
    expect(JSON.stringify(original.check)).toMatch(/offset|pointer/)
    session.writeBlank()
    await checked(session)
    expect(session.getSnapshot().document).toMatchObject({
      config: { actions: {} },
      canUndo: true,
      check: { status: "valid" },
    })
    session.undo()
    await checked(session)
    expect(session.getSnapshot().document).toMatchObject({
      text,
      config: null,
      check: original.check,
      canUndo: false,
    })
  },
)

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
  expect(session.getSnapshot()).toEqual({ document: null, loading: false, problem: "files" })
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
  call.mockResolvedValueOnce({ result: preview })
  await session.load([file, custom])
  expect(session.getSnapshot().document?.name).toBe(file.name)
})

it.each([false, true])("ignores superseded checks even if undo restores A (%s)", async (undo) => {
  const { session, open, call, doc } = setup()
  await open()
  const a = Promise.withResolvers<RuntimeAnswer<"validate">>()
  const b = Promise.withResolvers<RuntimeAnswer<"validate">>()
  call.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise)
  session.edit((draft) => {
    draft.lightLevel = 1
  })
  const textA = doc().text
  session.edit((draft) => {
    draft.lightLevel = 2
  })
  if (undo) {
    session.undo()
    expect(doc().text).toBe(textA)
    await checked(session)
    b.reject(new Error("obsolete"))
  } else {
    b.resolve(graph)
    await checked(session)
  }
  a.resolve({ failure })
  await a.promise
  await Promise.resolve()
  expect(doc().check).toEqual({ status: "valid" })
})

it("keeps redo through refused and unchanged edits, drops it for a new edit, and never mutates a snapshot", async () => {
  const { session, open, doc } = setup()
  await open()
  const original = doc()
  session.edit((draft) => {
    draft.lightLevel = 1
  })
  const edited = doc().text
  expect(original.text).toBe(blank)
  expect(original.config).not.toHaveProperty("lightLevel")
  session.undo()
  expect(doc()).toMatchObject({ canUndo: false, canRedo: true, text: original.text })
  const before = doc()
  session.edit(() => {})
  expect(() =>
    session.edit((draft) => {
      draft.lightLevel = 3
      addAction(draft, "!", { type: "lever", at: [0, 0, 0] })
    }),
  ).toThrow(EditError)
  expect(doc()).toBe(before)
  session.redo()
  expect(doc()).toMatchObject({ text: edited, canRedo: false })
  session.undo()
  session.edit((draft) => {
    draft.lightLevel = 2
  })
  session.redo()
  expect(doc()).toMatchObject({ canRedo: false, config: { lightLevel: 2 } })
})

it("keeps redo when an edit leaves a compact file as it was", async () => {
  const { session, call, doc } = setup()
  call.mockResolvedValueOnce({ result: preview })
  await session.load([schematic, new File([bounded], "a.interaction.json")])
  session.edit((draft) => {
    draft.lightLevel = 1
  })
  session.undo()
  session.edit((draft) => {
    draft.bounds = readConfig(bounded).bounds
  })
  expect(doc()).toMatchObject({ text: bounded, canUndo: false, canRedo: true })
})

it("keeps the result of a running text across edits and compares exact text on undo", async () => {
  const { session, open, simulate, doc } = setup()
  await open()
  const pending = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  simulate.mockReturnValueOnce(pending.promise)
  const running = session.run()
  session.edit((draft) => {
    draft.lightLevel = 2
  })
  await session.run()
  expect(simulate).toHaveBeenCalledTimes(1)
  pending.resolve({ result: output })
  await running
  expect(doc()).toMatchObject({ outdated: true, result: { kind: "graph", output } })
  session.undo()
  expect(doc().outdated).toBe(false)
  session.redo()
  expect(doc().outdated).toBe(true)
})

it("failed, crashed and cancelled reruns retain the result without stopping a pending check", async () => {
  const { session, open, call, simulate, doc, cancel, cancelRun } = setup()
  await open()
  await session.run()
  const result = doc().result
  simulate.mockResolvedValueOnce({ failure })
  await session.run()
  expect(doc().run).toEqual({ status: "failed", problem: failure })
  expect(doc().result).toBe(result)
  const check = Promise.withResolvers<RuntimeAnswer<"validate">>()
  call.mockReturnValueOnce(check.promise)
  session.edit((draft) => {
    draft.lightLevel = 5
  })
  expect(doc().run.status).toBe("idle")
  const pending = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  simulate.mockReturnValueOnce(pending.promise)
  const old = session.run()
  session.cancelRun()
  expect(cancelRun).toHaveBeenCalled()
  expect(cancel).not.toHaveBeenCalled()
  expect(doc().check.status).toBe("pending")
  expect(doc().result).toBe(result)
  simulate.mockRejectedValueOnce(new Error("crash"))
  await session.run()
  expect(doc().run).toEqual({ status: "failed", problem: "worker" })
  expect(doc().result).toBe(result)
  check.resolve({ failure })
  await checked(session)
  expect(doc().check).toEqual({ status: "failed", problem: failure })
  await session.run()
  const fresh = doc().result
  expect(fresh?.key).not.toBe(result?.key)
  pending.resolve({ result: { ...output, summary: "stale" } })
  await old
  expect(doc().result).toBe(fresh)
})

it("does not show a late failure for a different text", async () => {
  const { session, open, simulate, doc } = setup()
  await open()
  const pending = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  simulate.mockReturnValueOnce(pending.promise)
  const running = session.run()
  session.edit((draft) => {
    draft.lightLevel = 1
  })
  pending.resolve({ failure })
  await running
  expect(doc().run.status).toBe("idle")
})

it("keeps the document and history on selection, read, preview and worker errors", async () => {
  const { session, open, call, doc } = setup()
  await open()
  session.edit((draft) => {
    draft.lightLevel = 2
  })
  await checked(session)
  const before = doc()
  await session.load([])
  expect(session.getSnapshot().problem).toBe("files")
  expect(doc()).toBe(before)
  const custom = new File([], "test.interaction.json")
  vi.spyOn(custom, "arrayBuffer").mockRejectedValueOnce(new Error("unreadable"))
  await session.load([schematic, custom])
  expect(session.getSnapshot().problem).toBe("read")
  expect(doc()).toBe(before)
  call.mockRejectedValueOnce(new Error("worker crashed")).mockResolvedValueOnce({ failure })
  await session.load([schematic])
  expect(session.getSnapshot().problem).toBe("worker")
  expect(doc()).toBe(before)
  await session.load([schematic])
  expect(session.getSnapshot().problem).toEqual(failure)
  expect(doc()).toBe(before)
  call.mockResolvedValueOnce({ result: preview }).mockRejectedValueOnce(new Error("crash"))
  await session.load([schematic])
  expect(session.getSnapshot().problem).toBe("worker")
  expect(doc()).toBe(before)
  session.undo()
  expect(doc().text).toBe(blank)
})

it.each(["edit", "form"])("keeps a document that changed during a load (%s)", async (kind) => {
  const { session, open, call, doc } = setup()
  await open()
  const { key } = doc()
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<RuntimeAnswer<"preview">>()
  call.mockImplementationOnce(() => {
    started.resolve()
    return pending.promise
  })
  const loading = session.load([new File([], "next.litematic")], () => kind === "form")
  await started.promise
  if (kind === "edit") {
    session.edit((draft) => {
      draft.lightLevel = 1
    })
  }
  pending.resolve({ result: preview })
  expect(await loading).toBe(true)
  expect(session.getSnapshot().loading).toBe(false)
  expect(doc()).toMatchObject({ key, canUndo: kind === "edit" })
  call.mockResolvedValueOnce({ result: preview })
  expect(await session.load([new File([], "next.litematic")])).toBe(false)
  expect(doc()).toMatchObject({ name: "next.litematic", canUndo: false })
})

it("refuses an interaction file that is not UTF-8", async ({ onTestFinished }) => {
  const session = inlineWorker()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const bytes = new TextEncoder().encode('{"note": "?"}')
  bytes[bytes.indexOf(0x3f)] = 0xff
  await session.load([
    new File([blueprint], "bad.litematic"),
    new File([bytes], "bad.interaction.json"),
  ])
  expect(session.getSnapshot()).toMatchObject({
    document: null,
    loading: false,
    problem: { code: "E_INTERACTION_JSON" },
  })
})

it("ignores a read finishing after cancellation and one failing after replacement", async () => {
  const { session, call, open, doc } = setup()
  const old = new File([], "old.litematic")
  const first = Promise.withResolvers<ArrayBuffer>()
  const second = Promise.withResolvers<ArrayBuffer>()
  vi.spyOn(old, "arrayBuffer")
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  const cancelled = session.load([old])
  session.cancelLoad()
  first.resolve(new ArrayBuffer(0))
  await cancelled
  expect(session.getSnapshot()).toEqual({ document: null, loading: false })
  expect(call).not.toHaveBeenCalled()
  const replaced = session.load([old])
  await open()
  second.reject(new Error("late read error"))
  await replaced
  expect(doc().name).toBe(schematic.name)
})

it.each([false, true])(
  "rechecks the open document when a load is cancelled or superseded (%s)",
  async (replace) => {
    const { session, open, call, cancel, doc } = setup()
    await open()
    const old = Promise.withResolvers<RuntimeAnswer<"validate">>()
    const started = Promise.withResolvers<void>()
    const loading = Promise.withResolvers<RuntimeAnswer<"validate">>()
    const retry = Promise.withResolvers<RuntimeAnswer<"validate">>()
    call
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ result: preview })
      .mockImplementationOnce(() => {
        started.resolve()
        return loading.promise
      })
      .mockReturnValueOnce(retry.promise)
    session.edit((draft) => {
      draft.lightLevel = 1
    })
    const key = doc().key
    const load = session.load([schematic, new File([bounded], "test.interaction.json")])
    await started.promise
    if (replace) await session.load([])
    else session.cancelLoad()
    expect(cancel).toHaveBeenCalled()
    expect(call.mock.calls.at(-1)).toEqual([
      "validate",
      { sidecar: new TextEncoder().encode(doc().text) },
    ])
    retry.resolve(graph)
    await checked(session)
    old.resolve({ failure })
    loading.resolve(graph)
    await load
    expect(doc()).toMatchObject({ key, check: { status: "valid" }, canUndo: true })
  },
)

it("replaces only on successful load, cancels the old run, and ignores a superseded load", async () => {
  const { session, open, call, simulate, doc, cancelRun } = setup()
  await open()
  const key = doc().key
  const simulation = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  simulate.mockReturnValueOnce(simulation.promise)
  const running = session.run()
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<RuntimeAnswer<"preview">>()
  call.mockImplementationOnce(() => {
    started.resolve()
    return pending.promise
  })
  const old = session.load([new File([], "old.litematic")])
  await started.promise
  expect(doc().run.status).toBe("running")
  expect(cancelRun).not.toHaveBeenCalled()
  await open()
  expect(cancelRun).toHaveBeenCalled()
  expect(doc().key).not.toBe(key)
  const before = doc()
  call.mockClear()
  simulation.resolve({ result: output })
  pending.resolve({ result: preview })
  await Promise.all([old, running])
  expect(call).not.toHaveBeenCalled()
  expect(doc()).toBe(before)
})

it("merges discovery into current actions and drops a response after bounds change", async () => {
  const { session, call, doc } = setup()
  call.mockResolvedValueOnce({ result: preview })
  await session.load([schematic, new File([bounded], "a.interaction.json")])
  const found: RuntimeAnswer<"init"> = {
    result: {
      ...init,
      actions: [
        { id: "lever-1", type: "lever", at: [0, 1, 0], state: "lever" },
        { id: "button-1", type: "button", at: [2, 1, 0], state: "button" },
      ],
    },
  }
  const pending = Promise.withResolvers<RuntimeAnswer<"init">>()
  call.mockReturnValueOnce(pending.promise)
  const discovery = session.discover()
  session.edit((draft) => {
    draft.lightLevel = 2
  })
  const edited = doc().text
  pending.resolve(found)
  await discovery
  expect(doc().config).toEqual({
    ...readConfig(bounded),
    lightLevel: 2,
    actions: {
      toggle: { type: "lever", at: [0, 1, 0] },
      "button-1": { type: "button", at: [2, 1, 0] },
    },
  })
  expect(doc().discovery).toMatchObject({ status: "done", added: 1 })
  call.mockResolvedValueOnce(found)
  await session.discover()
  expect(doc().discovery).toMatchObject({ status: "done", added: 0 })
  session.undo()
  expect(doc().text).toBe(edited)
  const late = Promise.withResolvers<RuntimeAnswer<"init">>()
  call.mockReturnValueOnce(late.promise)
  const stale = session.discover()
  session.edit((draft) => {
    draft.bounds = preview.bounds
  })
  late.resolve(found)
  await stale
  expect(doc().discovery.status).toBe("none")
  expect(doc().config?.actions).toEqual(readConfig(bounded).actions)
})

/** The declared lever of `bounded` and `count` new buttons. */
function foundButtons(count: number): RuntimeAnswer<"init"> {
  const buttons = Array.from({ length: count }, (_, x) => ({
    id: `button-${x + 1}`,
    type: "button" as const,
    at: [x, 2, 0] as [number, number, number],
    state: "button",
  }))
  return {
    result: {
      ...init,
      actions: [{ id: "lever-1", type: "lever", at: [0, 1, 0], state: "lever" }, ...buttons],
    },
  }
}

it("refuses a detection with more than eight new actions and leaves the text alone", async () => {
  const { session, call, doc } = setup()
  call.mockResolvedValueOnce({ result: preview })
  await session.load([schematic, new File([bounded], "a.interaction.json")])
  call.mockResolvedValueOnce(foundButtons(9))
  await session.discover()
  expect(doc()).toMatchObject({
    text: bounded,
    canUndo: false,
    discovery: { status: "refused", found: 9 },
  })
  call.mockResolvedValueOnce(foundButtons(8))
  await session.discover()
  expect(doc().discovery).toMatchObject({ status: "done", added: 8 })
  session.undo()
  expect(doc().text).toBe(bounded)
})

it("runs edited live settings under a fresh key with transferable bytes", async ({
  onTestFinished,
}) => {
  const session = inlineWorker()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const text = JSON.stringify({
    mode: "live",
    placementOffset: [10, 20, -5],
    bounds: readConfig(bounded).bounds,
  })
  await session.load([
    new File([blueprint], "live.litematic"),
    new File([text], "clock.interaction.json"),
  ])
  await session.run()
  const result = session.getSnapshot().document?.result
  if (result?.kind !== "live") throw new Error("Missing live source")
  expect(result.source).toMatchObject({
    placementOffset: [10, 20, -5],
    bounds: { min: [8, 19, -7], max: [13, 24, -3] },
  })
  const { signal } = new AbortController()
  const first = await result.source.load(signal)
  const transferred = structuredClone(first, {
    transfer: [first.blueprint.buffer, first.sidecar.buffer],
  })
  expect(transferred).toEqual({
    blueprint: new Uint8Array(blueprint),
    sidecar: new TextEncoder().encode(text),
  })
  expect(await result.source.load(signal)).toEqual(transferred)
  session.edit((draft) => {
    draft.placementOffset = [1, 2, 3]
    draft.seed = 5
  })
  await session.run()
  const next = session.getSnapshot().document?.result
  if (next?.kind !== "live") throw new Error("Missing edited live source")
  expect(next.key).not.toBe(result.key)
  expect(next.source.placementOffset).toEqual([1, 2, 3])
  expect(readConfig(new TextDecoder().decode((await next.source.load(signal)).sidecar)).seed).toBe(
    5,
  )
})

it("keeps the last result when a live simulation cannot start", async ({ onTestFinished }) => {
  const session = inlineWorker()
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  await session.load([
    new File([blueprint], "stone-and-lava.litematic"),
    new File([bounded], "lever.interaction.json"),
  ])
  await session.run()
  const { result } = session.getSnapshot().document!
  expect(result?.kind).toBe("graph")
  session.edit((draft) => {
    delete draft.explore
    draft.mode = "live"
    draft.bounds = session.getSnapshot().document!.preview.bounds
  })
  await session.run()
  expect(session.getSnapshot().document).toMatchObject({
    run: { status: "failed", problem: { code: "E_UNSUPPORTED_MECHANISM" } },
  })
  expect(session.getSnapshot().document!.result).toBe(result)
})

it("detects at the placement offset and drops a response after it changes", async () => {
  const { session, call, doc, open } = setup()
  await open()
  session.edit((draft) => {
    draft.placementOffset = [0, 1, 0]
  })
  await checked(session)
  const pending = Promise.withResolvers<RuntimeAnswer<"init">>()
  call.mockReturnValueOnce(pending.promise)
  const discovery = session.discover()
  expect(call).toHaveBeenLastCalledWith("init", {
    blueprint: new Uint8Array([1, 2]),
    bounds: preview.bounds,
    placementOffset: [0, 1, 0],
  })
  session.edit((draft) => {
    draft.placementOffset = [0, 2, 0]
  })
  pending.resolve({ result: init })
  await discovery
  expect(doc().discovery.status).toBe("none")
})

it("reports a shared worker crash to both pending operations and accepts new requests", async () => {
  const { session, open, doc, call } = setup()
  await open()
  const crash = Promise.withResolvers<never>()
  call.mockReturnValueOnce(crash.promise).mockReturnValueOnce(crash.promise)
  session.edit((draft) => {
    draft.lightLevel = 5
  })
  const discovery = session.discover()
  crash.reject(new Error("crash"))
  await Promise.all([discovery, checked(session)])
  expect(doc().check).toEqual({ status: "failed", problem: "worker" })
  expect(doc().discovery).toEqual({ status: "failed", problem: "worker" })
  session.undo()
  call.mockResolvedValueOnce({ result: init })
  await session.discover()
  expect(doc().check.status).toBe("valid")
  expect(doc().discovery.status).toBe("done")
})

it("stops both workers, resumes the interrupted check on reconnection and rejects old replies", async () => {
  const { session, open, doc, call, simulate, cancel, cancelRun } = setup()
  await open()
  const check = Promise.withResolvers<RuntimeAnswer<"validate">>()
  const discovery = Promise.withResolvers<RuntimeAnswer<"init">>()
  const simulation = Promise.withResolvers<RuntimeAnswer<"simulate">>()
  call.mockReturnValueOnce(check.promise).mockReturnValueOnce(discovery.promise)
  simulate.mockReturnValueOnce(simulation.promise)
  session.edit((draft) => {
    draft.lightLevel = 1
  })
  const old = Promise.all([session.discover(), session.run()])
  session.stop()
  expect(cancel).toHaveBeenCalled()
  expect(cancelRun).toHaveBeenCalled()
  expect(doc().check.status).not.toBe("pending")
  expect(doc().discovery.status).toBe("none")
  expect(doc().run.status).toBe("idle")
  const unsubscribe = session.subscribe(vi.fn())
  await checked(session)
  unsubscribe()
  expect(doc().check.status).toBe("valid")
  call.mockResolvedValueOnce({ result: init })
  await session.discover()
  await session.run()
  const fresh = doc()
  check.resolve({ failure })
  discovery.resolve({ failure })
  simulation.resolve({ failure })
  await old
  expect(doc()).toBe(fresh)
  expect(doc().discovery.status).toBe("done")
  expect(doc().result?.kind).toBe("graph")
})

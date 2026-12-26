import {
  addFoundActions,
  type Config,
  editConfig,
  EditError,
  readConfig,
} from "@gtmc/microtiming/edit"
import type {
  Preview,
  RuntimeAnswer,
  RuntimeCalls,
  SimFailure,
  Simulated,
} from "@gtmc/microtiming/runtime"
import { isRecord, type Pos } from "@gtmc/microtiming/wire"

import { type LiveSource, localLiveSource } from "@/lib/microtiming/live-source"
import { RuntimeClient } from "@/lib/microtiming/runtime-client"

export type PlaygroundProblem = "files" | "tooLarge" | "read" | "worker" | SimFailure

/** Detection adds nothing when it finds more new actions than this. */
export const MAX_DETECTED_ACTIONS = 8

type Failed = { status: "failed"; problem: PlaygroundProblem }
type SkippedBlock = RuntimeCalls["init"]["result"]["skipped"][number]
type Client = Pick<RuntimeClient, "call" | "cancel">

interface PlaygroundState {
  readonly document: PlaygroundDocument | null
  readonly loading: boolean
  readonly problem?: PlaygroundProblem
}

export interface PlaygroundDocument {
  readonly key: string
  readonly name: string
  readonly preview: Preview
  readonly text: string
  readonly config: Config | null
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly check: { status: "pending" } | { status: "valid" } | Failed
  readonly discovery:
    | { status: "none" }
    | { status: "pending" }
    | { status: "done"; added: number; skipped: readonly SkippedBlock[] }
    | { status: "refused"; found: number }
    | Failed
  readonly run: { status: "idle" } | { status: "running" } | Failed
  readonly result: RunResult | null
  readonly outdated: boolean
}

type RunResult = { key: string } & (
  | { kind: "graph"; output: Simulated }
  | { kind: "live"; source: LiveSource }
)

function selectFiles(
  files: readonly File[],
): "files" | "tooLarge" | { schematic: File; interaction: File | undefined } {
  if (files.length < 1 || files.length > 2) return "files"
  const schematic = files.find((file) => file.name.toLowerCase().endsWith(".litematic"))
  const interaction = files.find((file) => file.name.toLowerCase().endsWith(".interaction.json"))
  if (!schematic || (files.length === 2 && !interaction)) return "files"
  if (schematic.size > 4 * 1024 * 1024 || (interaction && interaction.size > 128 * 1024)) {
    return "tooLarge"
  }
  return { schematic, interaction }
}

function parse(text: string): Config | null {
  try {
    return readConfig(text)
  } catch {
    // The worker reports the strict parser's diagnostic, including its pointer or offset.
    return null
  }
}

function blankText(bounds: Preview["bounds"]): string {
  return JSON.stringify({ bounds, defaultRoot: "cold", actions: {}, explore: {} }, null, 2) + "\n"
}

function isPos(value: unknown): value is Pos {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isInteger)
}

const interrupted: Failed = { status: "failed", problem: "worker" }

function schemaFailure(message: string, pointer: string): Failed {
  return {
    status: "failed",
    problem: { code: "E_INTERACTION_SCHEMA", message, details: { pointer } },
  }
}

export class PlaygroundSession {
  readonly #client: Client
  readonly #runner: Client
  readonly #listeners = new Set<() => void>()
  #state: PlaygroundState = { document: null, loading: false }
  #load = 0
  #lastKey = 0
  #blueprint!: Uint8Array<ArrayBuffer>
  #original?: { text: string; bytes: Uint8Array<ArrayBuffer> }
  #resultText?: string
  #undo: string[] = []
  #redo: string[] = []

  constructor(client: Client = new RuntimeClient(), runner: Client = new RuntimeClient()) {
    this.#client = client
    this.#runner = runner
  }

  getSnapshot = () => this.#state

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    // Next keeps hidden routes mounted but disconnects their effects and subscriptions.
    if (this.#state.document?.check === interrupted) this.#check(this.#state.document)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #publish(state: PlaygroundState) {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }

  #update(document: PlaygroundDocument) {
    this.#publish({ ...this.#state, document })
  }

  /**
   * Opens the files in place of the document. Answers true when the document changed meanwhile, by
   * an edit or as `changed` tells. The document then stays, and the caller has to ask again.
   */
  async load(files: readonly File[], changed = () => false): Promise<boolean> {
    this.cancelLoad()
    const selection = selectFiles(files)
    if (typeof selection === "string") {
      this.#publish({ document: this.#state.document, loading: false, problem: selection })
      return false
    }
    const id = ++this.#load
    const before = this.#state.document?.text
    const { schematic, interaction } = selection
    this.#publish({ document: this.#state.document, loading: true })
    const fail = (problem: PlaygroundProblem) => {
      if (this.#load === id) {
        this.#publish({ document: this.#state.document, loading: false, problem })
      }
      return false
    }
    let buffers: [ArrayBuffer, ArrayBuffer | undefined]
    try {
      buffers = await Promise.all([schematic.arrayBuffer(), interaction?.arrayBuffer()])
    } catch {
      return fail("read")
    }
    if (this.#load !== id) return false
    const blueprint = new Uint8Array(buffers[0])
    let preview: Preview
    const supplied = buffers[1] && new Uint8Array(buffers[1])
    try {
      const answer = await this.#client.call("preview", { blueprint })
      if (this.#load !== id) return false
      if ("failure" in answer) return fail(answer.failure)
      preview = answer.result
    } catch {
      return fail("worker")
    }
    let text: string | undefined
    try {
      text = supplied
        ? new TextDecoder("utf-8", { fatal: true }).decode(supplied)
        : blankText(preview.bounds)
    } catch {
      // Not UTF-8. The check below answers with the simulator's own message.
    }
    const check = await this.#validate(supplied ?? new TextEncoder().encode(text))
    if (this.#load !== id) return false
    if (check.status === "failed" && check.problem === "worker") return fail("worker")
    // Editing or downloading a text with replaced characters would lose the original bytes.
    if (text === undefined) return fail(check.status === "failed" ? check.problem : "read")
    if (this.#state.document?.text !== before || changed()) {
      this.#publish({ document: this.#state.document, loading: false })
      return true
    }
    if (this.#state.document?.run.status === "running") this.#runner.cancel()
    this.#blueprint = blueprint
    this.#original = supplied && { text, bytes: supplied }
    this.#undo = []
    this.#redo = []
    this.#resultText = undefined
    this.#publish({
      loading: false,
      document: {
        key: String(++this.#lastKey),
        name: schematic.name,
        preview,
        text,
        config: parse(text),
        canUndo: false,
        canRedo: false,
        check,
        discovery: { status: "none" },
        run: { status: "idle" },
        result: null,
        outdated: false,
      },
    })
    return false
  }

  cancelLoad(): void {
    if (!this.#state.loading) return
    this.#load++
    this.#client.cancel()
    let { document } = this.#state
    if (document?.discovery.status === "pending") {
      document = { ...document, discovery: { status: "none" } }
    }
    if (document?.check.status === "pending") {
      this.#state = { loading: false, document }
      this.#check(document)
    } else this.#publish({ loading: false, document })
  }

  #bytes(text: string) {
    return this.#original?.text === text ? this.#original.bytes : new TextEncoder().encode(text)
  }

  async #validate(sidecar: Uint8Array): Promise<PlaygroundDocument["check"]> {
    try {
      const answer = await this.#client.call("validate", { sidecar })
      return "failure" in answer
        ? { status: "failed", problem: answer.failure }
        : { status: "valid" }
    } catch {
      return { status: "failed", problem: "worker" }
    }
  }

  #check(document: PlaygroundDocument) {
    // Each request owns a fresh status, even when undo restores the same text.
    const pending = { status: "pending" } as const
    void this.#validate(this.#bytes(document.text)).then((check) => {
      const current = this.#state.document
      if (current?.check === pending) this.#update({ ...current, check })
    })
    this.#update({ ...document, check: pending })
  }

  edit(change: (draft: Config) => void): void {
    const { document } = this.#state
    if (!document?.config) return
    this.#replace(document, editConfig(document.text, change))
  }

  /** Replaces a text that cannot be read with a blank configuration, as one undo step. */
  writeBlank(): void {
    const { document } = this.#state
    if (document) this.#replace(document, blankText(document.preview.bounds))
  }

  #replace(document: PlaygroundDocument, text: string) {
    if (document.text === text) return
    this.#undo.push(document.text)
    this.#redo.length = 0
    this.#apply(document, text)
  }

  undo(): void {
    const text = this.#undo.pop()
    if (text === undefined) return
    const document = this.#state.document!
    this.#redo.push(document.text)
    this.#apply(document, text)
  }

  redo(): void {
    const text = this.#redo.pop()
    if (text === undefined) return
    const document = this.#state.document!
    this.#undo.push(document.text)
    this.#apply(document, text)
  }

  #apply(document: PlaygroundDocument, text: string) {
    const config = parse(text)
    const { config: previous } = document
    const moved =
      previous &&
      JSON.stringify([previous.bounds, previous.placementOffset]) !==
        JSON.stringify([config?.bounds, config?.placementOffset])
    this.#check({
      ...document,
      text,
      config,
      canUndo: !!this.#undo.length,
      canRedo: !!this.#redo.length,
      discovery: moved || !config ? { status: "none" } : document.discovery,
      outdated: !!document.result && text !== this.#resultText,
      run: document.run.status === "failed" ? { status: "idle" } : document.run,
    })
  }

  async discover(): Promise<void> {
    const { document } = this.#state
    if (!document?.config || document.discovery.status === "pending") return
    const { bounds, placementOffset } = document.config
    const params: RuntimeCalls["init"]["params"] = { blueprint: this.#blueprint }
    if (bounds !== undefined) {
      if (!isRecord(bounds) || !isPos(bounds.min) || !isPos(bounds.max)) {
        const discovery = schemaFailure("expected min and max positions", "/bounds")
        return this.#update({ ...document, discovery })
      }
      params.bounds = { min: bounds.min, max: bounds.max }
    }
    if (placementOffset !== undefined) {
      if (!isPos(placementOffset)) {
        const discovery = schemaFailure("expected a position", "/placementOffset")
        return this.#update({ ...document, discovery })
      }
      params.placementOffset = placementOffset
    }
    const pending = { status: "pending" } as const
    this.#update({ ...document, discovery: pending })
    // Only the request that still owns the pending status may settle it.
    const settle = (discovery: PlaygroundDocument["discovery"]) => {
      const current = this.#state.document
      if (current?.discovery === pending) this.#update({ ...current, discovery })
    }
    let answer: RuntimeAnswer<"init">
    try {
      answer = await this.#client.call("init", params)
    } catch {
      return settle({ status: "failed", problem: "worker" })
    }
    if ("failure" in answer) return settle({ status: "failed", problem: answer.failure })
    const current = this.#state.document
    if (current?.discovery !== pending) return
    const { actions, skipped } = answer.result
    let added = 0
    let text: string
    try {
      text = editConfig(current.text, (draft) => {
        added = addFoundActions(draft, actions)
      })
    } catch (error) {
      if (!(error instanceof EditError)) throw error
      const pointer = error.problem.code === "notObject" ? "/actions" : ""
      return settle(schemaFailure(error.message, pointer))
    }
    if (added > MAX_DETECTED_ACTIONS) return settle({ status: "refused", found: added })
    const next: PlaygroundDocument = { ...current, discovery: { status: "done", added, skipped } }
    if (added) this.#replace(next, text)
    else this.#update(next)
  }

  async run(): Promise<void> {
    const { document } = this.#state
    if (!document || document.run.status === "running") return
    const running = { status: "running" } as const
    const { text } = document
    const blueprint = this.#blueprint
    const sidecar = this.#bytes(text)
    this.#update({ ...document, run: running })
    const fail = (problem: PlaygroundProblem) => {
      const current = this.#state.document
      if (current?.run === running) {
        this.#update({
          ...current,
          run: current.text === text ? { status: "failed", problem } : { status: "idle" },
        })
      }
    }
    const key = String(++this.#lastKey)
    let result: RunResult
    try {
      if (document.config?.mode === "live") {
        // The player opens the simulation again. Opening it here first keeps the last result when
        // that fails.
        const answer = await this.#runner.call("openLive", { blueprint, sidecar })
        if ("failure" in answer) return fail(answer.failure)
        result = {
          kind: "live",
          key,
          source: localLiveSource(key, { blueprint, sidecar }, answer.result),
        }
      } else {
        const answer = await this.#runner.call("simulate", { blueprint, sidecar })
        if ("failure" in answer) return fail(answer.failure)
        result = { kind: "graph", key, output: answer.result }
      }
    } catch {
      return fail("worker")
    }
    const current = this.#state.document
    if (current?.run !== running) return
    this.#resultText = text
    this.#update({ ...current, run: { status: "idle" }, result, outdated: text !== current.text })
  }

  cancelRun(): void {
    const { document } = this.#state
    if (document?.run.status !== "running") return
    this.#runner.cancel()
    this.#update({ ...document, run: { status: "idle" } })
  }

  stop(): void {
    this.#load++
    this.#client.cancel()
    this.#runner.cancel()
    const { document } = this.#state
    this.#publish({
      ...this.#state,
      loading: false,
      document: document && {
        ...document,
        check: document.check.status === "pending" ? interrupted : document.check,
        discovery:
          document.discovery.status === "pending" ? { status: "none" } : document.discovery,
        run: document.run.status === "running" ? { status: "idle" } : document.run,
      },
    })
  }
}

import type { RuntimeAnswer, RuntimeCalls, Simulated } from "@gtmc/microtiming/runtime"

import { type LiveSource, localLiveSource } from "@/lib/microtiming/live-source"
import { RuntimeClient } from "@/lib/microtiming/runtime-client"

export type PlaygroundProblem =
  | "files"
  | "tooLarge"
  | "read"
  | "worker"
  | Extract<RuntimeAnswer, { failure: unknown }>["failure"]

export interface PlaygroundState {
  readonly phase: "idle" | "loading" | "ready" | "live" | "building" | "built"
  readonly input?: {
    readonly name: string
    readonly sidecar: string
    readonly init: RuntimeCalls["init"]["result"] | null
  }
  readonly live?: LiveSource
  readonly output?: Simulated
  readonly problem?: PlaygroundProblem
}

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

export class PlaygroundSession {
  readonly #client: Pick<RuntimeClient, "call" | "cancel">
  readonly #listeners = new Set<() => void>()
  #state: PlaygroundState = { phase: "idle" }
  #bytes?: RuntimeCalls["simulate"]["params"]

  constructor(client: Pick<RuntimeClient, "call" | "cancel"> = new RuntimeClient()) {
    this.#client = client
  }

  getSnapshot = () => this.#state

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #publish(state: PlaygroundState) {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }

  async load(files: readonly File[]): Promise<void> {
    if (this.#state.phase === "loading" || this.#state.phase === "building") this.#client.cancel()
    this.#bytes = undefined
    const selection = selectFiles(files)
    if (typeof selection === "string") return this.#publish({ phase: "idle", problem: selection })

    const { schematic, interaction } = selection
    // The snapshot also identifies this operation: cancelling a worker can't stop a File read.
    const loading: PlaygroundState = { phase: "loading" }
    this.#publish(loading)
    if (this.#state !== loading) return
    let buffers: [ArrayBuffer, ArrayBuffer | undefined]
    try {
      buffers = await Promise.all([schematic.arrayBuffer(), interaction?.arrayBuffer()])
    } catch {
      if (this.#state === loading) this.#publish({ phase: "idle", problem: "read" })
      return
    }
    if (this.#state !== loading) return

    const blueprint = new Uint8Array(buffers[0])
    try {
      let init: RuntimeCalls["init"]["result"] | null = null
      let sidecar: Uint8Array<ArrayBuffer>
      if (buffers[1]) {
        sidecar = new Uint8Array(buffers[1])
      } else {
        const answer = await this.#client.call("init", { blueprint })
        if (this.#state !== loading) return
        if ("failure" in answer) return this.#publish({ phase: "idle", problem: answer.failure })
        init = answer.result
        sidecar = new TextEncoder().encode(init.sidecar)
      }
      const validation = await this.#client.call("validate", { sidecar })
      if (this.#state !== loading) return
      if ("failure" in validation) {
        return this.#publish({ phase: "idle", problem: validation.failure })
      }
      const input = {
        name: schematic.name,
        sidecar: init?.sidecar ?? new TextDecoder().decode(sidecar),
        init,
      }
      if (validation.result.mode === "live") {
        return this.#publish({
          phase: "live",
          input,
          live: localLiveSource(schematic.name, { blueprint, sidecar }, validation.result),
        })
      }

      this.#bytes = { blueprint, sidecar }
      this.#publish({ phase: "ready", input })
    } catch {
      if (this.#state === loading) this.#publish({ phase: "idle", problem: "worker" })
    }
  }

  async build(): Promise<void> {
    const { input, phase } = this.#state
    if (!input || !this.#bytes || phase === "building") return
    const building: PlaygroundState = { phase: "building", input }
    this.#publish(building)
    if (this.#state !== building) return
    let answer: RuntimeAnswer<"simulate">
    try {
      answer = await this.#client.call("simulate", this.#bytes)
    } catch {
      if (this.#state === building) this.#publish({ phase: "ready", input, problem: "worker" })
      return
    }
    if (this.#state !== building) return
    this.#publish(
      "failure" in answer
        ? { phase: "ready", input, problem: answer.failure }
        : { phase: "built", input, output: answer.result },
    )
  }

  cancel(): void {
    this.#client.cancel()
    const { phase, input } = this.#state
    if (phase === "loading") this.#publish({ phase: "idle" })
    if (phase === "building" && input) this.#publish({ phase: "ready", input })
  }
}

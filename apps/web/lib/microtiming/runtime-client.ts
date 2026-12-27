import type {
  RuntimeAnswer,
  RuntimeCalls,
  RuntimeMethod,
  RuntimeResponse,
} from "@gtmc/microtiming/runtime"

interface Pending {
  resolve(answer: RuntimeAnswer): void
  reject(reason: Error): void
}

/**
 * Runs the simulator off the main thread. The worker starts with the first call and stays warm;
 * calls run one at a time, in order.
 */
export class RuntimeClient {
  #worker: Worker | null = null
  #pending = new Map<number, Pending>()
  #lastId = 0

  /** Rejects with an `AbortError` after `cancel`, or with the error that crashed the worker. */
  call<M extends RuntimeMethod>(
    method: M,
    params: RuntimeCalls[M]["params"],
  ): Promise<RuntimeAnswer<M>> {
    return new Promise((resolve, reject) => {
      const worker = (this.#worker ??= this.#start())
      const id = ++this.#lastId
      // eslint-disable-next-line unicorn/require-post-message-target-origin -- Workers have no target origin.
      worker.postMessage({ id, method, params })
      // The worker answers a request with its own method's result.
      this.#pending.set(id, { resolve: (answer) => resolve(answer as RuntimeAnswer<M>), reject })
    })
  }

  /** Stops the running call and every queued one; the next call starts a new worker. */
  cancel(): void {
    this.#stop(new DOMException("simulation cancelled", "AbortError"))
  }

  #start(): Worker {
    const worker = new Worker(new URL("./runtime.worker.ts", import.meta.url), { type: "module" })
    worker.addEventListener("message", ({ data }: MessageEvent<RuntimeResponse>) => {
      // A message already queued when its worker was stopped has no entry left.
      this.#pending.get(data.id)?.resolve(data.answer)
      this.#pending.delete(data.id)
    })
    worker.addEventListener("error", (event) => {
      if (worker === this.#worker) {
        this.#stop(new Error(event.message || "simulation worker failed"))
      }
    })
    return worker
  }

  #stop(reason: Error): void {
    this.#worker?.terminate()
    this.#worker = null
    for (const { reject } of this.#pending.values()) reject(reason)
    this.#pending.clear()
  }
}

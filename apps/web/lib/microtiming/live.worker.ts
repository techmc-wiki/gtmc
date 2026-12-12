/// <reference lib="webworker" />

import { startWorker } from "@gtmc/microtiming/live"

declare const self: DedicatedWorkerGlobalScope

startWorker(self)

/// <reference lib="webworker" />

import { startRuntime } from "@gtmc/microtiming/runtime"

declare const self: DedicatedWorkerGlobalScope

startRuntime(self)

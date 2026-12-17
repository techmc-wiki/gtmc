import { afterEach, expect, test, vi } from "vite-plus/test"

import { probeGpuCapability } from "./capability"

function stubWebGL2(context: unknown): void {
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => context }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test("reports WebGL2 without any WebGPU API", async () => {
  vi.stubGlobal("navigator", {})
  stubWebGL2({ getExtension: () => null })

  expect(await probeGpuCapability()).toEqual({
    webgpu: "none",
    webgl2: true,
    vendor: "unknown",
    renderer: "unknown",
  })
})

test("reports a missing adapter and missing WebGL2", async () => {
  vi.stubGlobal("navigator", { gpu: { requestAdapter: async () => null } })
  stubWebGL2(null)

  expect(await probeGpuCapability()).toEqual({
    webgpu: "no_adapter",
    webgl2: false,
    vendor: "unknown",
    renderer: "unknown",
  })
})

test("classifies a software adapter as software", async () => {
  vi.stubGlobal("navigator", {
    gpu: {
      requestAdapter: async () => ({
        info: {
          vendor: "Google Inc.",
          architecture: "SwiftShader",
          description: "Google SwiftShader",
          device: "",
        },
      }),
    },
  })
  stubWebGL2({ getExtension: () => ({ loseContext: () => {} }) })

  expect(await probeGpuCapability()).toEqual({
    webgpu: "adapter",
    webgl2: true,
    vendor: "other",
    renderer: "software",
  })
})

test("classifies a hardware adapter by vendor", async () => {
  vi.stubGlobal("navigator", {
    gpu: {
      requestAdapter: async () => ({
        info: { vendor: "Apple", architecture: "M2", description: "Apple M2", device: "" },
      }),
    },
  })
  stubWebGL2({ getExtension: () => null })

  expect(await probeGpuCapability()).toEqual({
    webgpu: "adapter",
    webgl2: true,
    vendor: "apple",
    renderer: "hardware",
  })
})

test("reports adapter probe failures", async () => {
  vi.stubGlobal("navigator", {
    gpu: { requestAdapter: async () => Promise.reject(new Error("blocked")) },
  })
  stubWebGL2({ getExtension: () => null })

  expect((await probeGpuCapability()).webgpu).toBe("error")
})

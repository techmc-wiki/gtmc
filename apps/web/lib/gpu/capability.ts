/// <reference types="@webgpu/types" />

export interface GpuCapability {
  webgpu: "none" | "no_adapter" | "adapter" | "error"
  webgl2: boolean
  vendor: string
  renderer: "hardware" | "software" | "unknown"
}

function hasWebGL2(): boolean {
  try {
    const context = document.createElement("canvas").getContext("webgl2")
    if (!context) return false
    context.getExtension("WEBGL_lose_context")?.loseContext()
    return true
  } catch {
    return false
  }
}

function vendorGroup(vendor: string): string {
  const value = vendor.toLowerCase()
  if (!value) return "unknown"
  if (value.includes("apple")) return "apple"
  if (value.includes("intel")) return "intel"
  if (value.includes("nvidia")) return "nvidia"
  if (value.includes("amd") || value.includes("radeon")) return "amd"
  if (value.includes("qualcomm") || value.includes("adreno")) return "qualcomm"
  return "other"
}

function rendererGroup(info: GPUAdapterInfo): GpuCapability["renderer"] {
  const description = `${info.vendor} ${info.architecture} ${info.description}`.toLowerCase()
  if (/swiftshader|llvmpipe|software|softpipe/.test(description)) return "software"
  if (info.vendor || info.architecture || info.device) return "hardware"
  return "unknown"
}

function unavailable(webgpu: GpuCapability["webgpu"], webgl2: boolean): GpuCapability {
  return { webgpu, webgl2, vendor: "unknown", renderer: "unknown" }
}

/**
 * Probes capabilities for every visitor, including those who never reach a GPU canvas.
 * WebGPU device acquisition is reported separately by `getSharedGpu`, where it actually happens.
 */
export async function probeGpuCapability(): Promise<GpuCapability> {
  const webgl2 = hasWebGL2()
  if (!("gpu" in navigator)) return unavailable("none", webgl2)

  try {
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) return unavailable("no_adapter", webgl2)
    return {
      webgpu: "adapter",
      webgl2,
      vendor: vendorGroup(adapter.info.vendor),
      renderer: rendererGroup(adapter.info),
    }
  } catch {
    return unavailable("error", webgl2)
  }
}

"use client"

import { track } from "@vercel/analytics"
import { useEffect } from "react"

import { probeGpuCapability } from "@/lib/gpu/capability"

/** Reports the WebGPU/WebGL2 compatibility of a visitor once per page load. */
export function GpuCapabilityAnalytics() {
  useEffect(() => {
    let active = true
    void probeGpuCapability().then((capability) => {
      if (!active) return
      track("gpu_capability", {
        webgpu: capability.webgpu,
        webgl2: capability.webgl2 ? "yes" : "no",
        vendor: capability.vendor,
        renderer: capability.renderer,
      })
    })
    return () => {
      active = false
    }
  }, [])

  return null
}

/// <reference types="@webgpu/types" />

import { track } from "@vercel/analytics"
import { type Gpu, init, sampler, type Texture, texture } from "vgpu"

export interface AtlasTexture {
  texture: Texture
  sampler: GPUSampler
}

type GpuLostListener = (info: GPUDeviceLostInfo, gpu: Gpu) => void

let sharedGpu: Promise<Gpu> | undefined
const lossListeners = new Set<GpuLostListener>()
const atlases = new WeakMap<Gpu, Map<string, AtlasTexture>>()

let initReported = false

function reportInit(result: "ok" | "failed", reason: string): void {
  if (initReported) return
  initReported = true
  track("gpu_init", { result, reason })
}

function failureReason(error: unknown): string {
  if (!("gpu" in navigator)) return "no_api"
  return error instanceof Error && error.name ? error.name : "unknown"
}

/**
 * One WebGPU device for every canvas on the page.
 *
 * A device owns a finite set of buffers and textures. Sharing it lets the
 * article viewers and the decorative canvases reuse one pipeline cache, and a
 * device loss reaches every consumer through {@link onGpuLost}.
 */
export function getSharedGpu(): Promise<Gpu> {
  sharedGpu ??= init()
    .then((gpu) => {
      reportInit("ok", "none")
      void gpu.lost.then((info) => {
        sharedGpu = undefined
        atlases.delete(gpu)
        try {
          for (const listener of lossListeners) listener(info, gpu)
        } finally {
          gpu.dispose()
        }
      })
      return gpu
    })
    .catch((error: unknown) => {
      reportInit("failed", failureReason(error))
      throw error
    })
  return sharedGpu
}

export function onGpuLost(listener: GpuLostListener): () => void {
  lossListeners.add(listener)
  return () => {
    lossListeners.delete(listener)
  }
}

/**
 * Upload one atlas image per `key`, so two consumers with different atlases do
 * not receive each other's texture.
 */
export function getAtlasTexture(gpu: Gpu, key: string, bitmap: ImageBitmap): AtlasTexture {
  let byKey = atlases.get(gpu)
  if (!byKey) {
    byKey = new Map()
    atlases.set(gpu, byKey)
  }
  const cached = byKey.get(key)
  if (cached) return cached

  const size: [number, number] = [bitmap.width, bitmap.height]
  const atlas = texture(gpu, {
    kind: "2d",
    size,
    format: "rgba8unorm",
    usage: ["texture_binding", "copy_dst", "render_attachment"],
  })
  gpu.gpu.queue.copyExternalImageToTexture({ source: bitmap }, { texture: atlas.gpu }, size)

  const assets = {
    texture: atlas,
    sampler: sampler(gpu, { magFilter: "nearest", minFilter: "nearest" }),
  }
  byKey.set(key, assets)
  return assets
}

/// <reference types="@webgpu/types" />

import { type Gpu, init, sampler, type Texture, texture } from "vgpu"

interface AtlasTexture {
  texture: Texture
  sampler: GPUSampler
}

type GpuLostListener = (info: GPUDeviceLostInfo, gpu: Gpu) => void

let sharedGpu: Promise<Gpu> | undefined
const lossListeners = new Set<GpuLostListener>()
const atlases = new WeakMap<Gpu, AtlasTexture>()

export function getSharedGpu(): Promise<Gpu> {
  sharedGpu ??= init().then((gpu) => {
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
  return sharedGpu
}

export function onGpuLost(listener: GpuLostListener): () => void {
  lossListeners.add(listener)
  return () => {
    lossListeners.delete(listener)
  }
}

export function getAtlasTexture(gpu: Gpu, bitmap: ImageBitmap): AtlasTexture {
  const cached = atlases.get(gpu)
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
  atlases.set(gpu, assets)
  return assets
}

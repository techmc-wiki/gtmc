/// <reference types="@vgpu/wgsl/wgsl-types" />
/// <reference types="@webgpu/types" />

import {
  buildItemMesh,
  buildSectionMesh,
  PONDER_PALETTE,
  type PonderResources,
  type PonderScene,
  type QuadBuffer,
  type SceneCamera,
  type Vec3,
  VERTEX_ATTRIBUTES,
  VERTEX_STRIDE_FLOATS,
  type WorldSectionElement,
} from "@gtmc/ponder"
import {
  type Draw,
  draw,
  type Frame,
  frame as renderFrame,
  type FramePass,
  type Geometry,
  type GeometryAttributes,
  geometry,
  type Gpu,
  type Surface,
  surface,
  type Texture,
  uniforms,
} from "vgpu"

import blockShader from "./shaders/block.wgsl"
import gridShader from "./shaders/grid.wgsl"
import lineShader from "./shaders/line.wgsl"
import particleShader from "./shaders/particle.wgsl"
import shadowShader from "./shaders/shadow.wgsl"

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
// Orthographic view of item model units. Positive z is closer to the viewer.
const ICON_PROJECTION = new Float32Array([
  1 / 8,
  0,
  0,
  0,
  0,
  1 / 8,
  0,
  0,
  0,
  0,
  -1 / 32,
  0,
  -1,
  -1,
  0.75,
  1,
])
const OPAQUE_DEPTH = { write: true, compare: "less" } as const
const TRANSLUCENT_DEPTH = { write: false, compare: "less" } as const
/** Blocks the floor grid reaches past the structure on each side. */
const GRID_MARGIN = 2
const PARTICLE_CAPACITY = 2048
const PARTICLE_STRIDE = 12
const PARTICLE_ATTRIBUTES = {
  center: "float32x3",
  size: "float32",
  uv_rect: "float32x4",
  color: "float32x4",
} as const
const LINE_CAPACITY = 4096
const LINE_STRIDE = 11
const LINE_ATTRIBUTES = {
  a: "float32x3",
  b: "float32x3",
  color: "float32x4",
  width_px: "float32",
} as const

type ModelMatrix = ArrayLike<number>

interface Drawable {
  geometry: Geometry
  draw: Draw
}

interface QuadSlot extends Drawable {
  capacityQuads: number
  quadCount: number
}

interface SortBuffer {
  depthKey: number[]
  order: Uint32Array<ArrayBuffer>
  depths: Float64Array<ArrayBuffer>
  indices: Uint32Array<ArrayBuffer>
}

interface SectionRecord {
  version: number
  opaque?: QuadSlot
  translucent?: QuadSlot
  sort?: SortBuffer
  centers: QuadBuffer["centers"]
  center: Vec3
  model: ModelMatrix
  brightness: number
  depth: number
}

interface InstanceSlot extends Drawable {
  data: Float32Array<ArrayBuffer>
  capacity: number
}

interface ObjectUniforms {
  model: ModelMatrix
  brightness: number
  alpha_cutoff: number
}

function disposeDrawable(slot: Drawable | undefined): void {
  if (!slot) return
  slot.draw.dispose()
  slot.geometry.destroy()
}

function writeQuadIndices(out: Uint32Array, index: number, quad: number): void {
  const i = index * 6
  const v = quad * 4
  out[i] = v
  out[i + 1] = v + 1
  out[i + 2] = v + 2
  out[i + 3] = v
  out[i + 4] = v + 2
  out[i + 5] = v + 3
}

function quadGeometry(gpu: Gpu, mesh: QuadBuffer, capacity: number): Geometry {
  // Mesh buffers are allocated by the mesher with Float32Array, never SharedArrayBuffer.
  const vertices = mesh.vertices as Float32Array<ArrayBuffer>
  const data =
    capacity === mesh.quadCount ? vertices : new Float32Array(capacity * 4 * VERTEX_STRIDE_FLOATS)
  if (data !== vertices) data.set(vertices)
  const indices = new Uint32Array(capacity * 6)
  for (let i = 0; i < capacity; i += 1) writeQuadIndices(indices, i, i)
  return geometry(gpu, {
    buffers: [{ data, attributes: VERTEX_ATTRIBUTES, stride: VERTEX_STRIDE_FLOATS * 4 }],
    indices,
  })
}

function sortTranslucent(
  record: SectionRecord,
  slot: QuadSlot,
  direction: SceneCamera["viewDir"],
): void {
  const model = record.model
  const [x, y, z] = direction
  // Project the model matrix onto the viewing direction once per section.
  const dx = x * model[0] + y * model[1] + z * model[2]
  const dy = x * model[4] + y * model[5] + z * model[6]
  const dz = x * model[8] + y * model[9] + z * model[10]
  const offset = x * model[12] + y * model[13] + z * model[14]
  const { center } = record
  record.depth = dx * center.x + dy * center.y + dz * center.z + offset

  const sort = (record.sort ??= {
    depthKey: [],
    order: new Uint32Array(slot.capacityQuads),
    depths: new Float64Array(slot.capacityQuads),
    indices: new Uint32Array(slot.capacityQuads * 6),
  })
  const { centers } = record
  const { depthKey, order, depths, indices } = sort
  if (depthKey[0] === dx && depthKey[1] === dy && depthKey[2] === dz && depthKey[3] === offset) {
    return
  }
  depthKey[0] = dx
  depthKey[1] = dy
  depthKey[2] = dz
  depthKey[3] = offset

  for (let i = 0; i < slot.quadCount; i += 1) {
    order[i] = i
    const c = i * 3
    depths[i] = dx * centers[c] + dy * centers[c + 1] + dz * centers[c + 2]
  }
  order.subarray(0, slot.quadCount).sort((a, b) => depths[a] - depths[b])
  for (let i = 0; i < slot.quadCount; i += 1) writeQuadIndices(indices, i, order[i])
  slot.geometry.writeIndices(indices.subarray(0, slot.quadCount * 6))
}

export class PonderRenderer {
  readonly #gpu: Gpu
  readonly #canvas: HTMLCanvasElement
  readonly #surface: Surface
  #resources: PonderResources
  #atlasBindings: { atlas: Texture; atlas_sampler: GPUSampler }
  #texelWidth: number
  #texelHeight: number
  readonly #frameUniforms
  readonly #shadow: Draw
  readonly #grid: Draw
  #gridColor: readonly [number, number, number] | null = null
  readonly #sections = new Map<WorldSectionElement, SectionRecord>()
  readonly #liveSections = new Set<WorldSectionElement>()
  readonly #sorted: SectionRecord[] = []
  readonly #items = new Map<string, QuadSlot | null>()
  #particles?: InstanceSlot
  #lines?: InstanceSlot

  constructor(
    gpu: Gpu,
    canvas: HTMLCanvasElement,
    atlasTexture: Texture,
    atlasSampler: GPUSampler,
    resources: PonderResources,
  ) {
    this.#gpu = gpu
    this.#canvas = canvas
    this.#resources = resources
    this.#atlasBindings = { atlas: atlasTexture, atlas_sampler: atlasSampler }
    this.#texelWidth = 1 / resources.atlasSize.width
    this.#texelHeight = 1 / resources.atlasSize.height
    this.#surface = surface(gpu, canvas, {
      clearColor: [0, 0, 0, 0],
      depth: true,
      msaa: true,
      dpr: [1, 2],
    })
    this.#frameUniforms = uniforms(gpu, {
      view_proj: IDENTITY as ModelMatrix,
      cam_right: [1, 0, 0, 0],
      cam_up: [0, 1, 0, 0],
      viewport: [1, 1, this.#texelWidth, this.#texelHeight],
    })
    this.#shadow = draw(gpu, {
      shader: shadowShader,
      vertices: 6,
      blend: "alpha",
      depth: TRANSLUCENT_DEPTH,
      set: { frame: this.#frameUniforms },
    })
    this.#grid = draw(gpu, {
      shader: gridShader,
      vertices: 6,
      blend: "alpha",
      depth: TRANSLUCENT_DEPTH,
      set: { frame: this.#frameUniforms },
    })
  }

  /**
   * Draws a unit grid under the structure's bottom layer, `GRID_MARGIN` blocks wider on
   * each side, in sRGB `color`; `null` hides it. The caller invalidates the player.
   */
  setGrid(color: readonly [number, number, number] | null): void {
    this.#gridColor = color
  }

  /**
   * Draws with another atlas from the next frame on. Meshes hold atlas coordinates and draws hold
   * the atlas binding, so both are rebuilt. The caller invalidates the player.
   */
  setTextures(atlasTexture: Texture, resources: PonderResources): void {
    if (this.#atlasBindings.atlas === atlasTexture && this.#resources === resources) return
    this.#resources = resources
    this.#atlasBindings = { ...this.#atlasBindings, atlas: atlasTexture }
    this.#texelWidth = 1 / resources.atlasSize.width
    this.#texelHeight = 1 / resources.atlasSize.height
    this.#disposeTextured()
  }

  encode(frame: Frame, scene: PonderScene, camera: SceneCamera, pt: number): void {
    this.#frameUniforms.set({
      view_proj: camera.viewProj,
      cam_right: [...camera.camRight, 0],
      cam_up: [...camera.camUp, 0],
      viewport: [
        this.#canvas.clientWidth,
        this.#canvas.clientHeight,
        this.#texelWidth,
        this.#texelHeight,
      ],
    })
    this.#liveSections.clear()
    for (const element of scene.elements) {
      if (element.kind === "section") this.#liveSections.add(element)
    }
    for (const [section, record] of this.#sections) {
      if (!this.#liveSections.has(section)) {
        disposeDrawable(record.opaque)
        disposeDrawable(record.translucent)
        this.#sections.delete(section)
      }
    }
    this.#sorted.length = 0

    frame.pass(this.#surface, (pass) => {
      for (const section of scene.elements) {
        if (section.kind !== "section" || !section.visible || section.fade.get(pt) < 1 / 1024) {
          continue
        }
        const record = this.#sectionRecord(scene, section)
        if (!record.opaque?.quadCount && !record.translucent?.quadCount) continue
        record.model = section.modelMatrix(pt)
        record.brightness = section.brightness(pt)
        if (record.opaque?.quadCount) {
          this.#drawQuads(pass, record.opaque, record.model, record.brightness, 0.1)
        }
        if (record.translucent?.quadCount) {
          sortTranslucent(record, record.translucent, camera.viewDir)
          this.#sorted.push(record)
        }
      }
      for (const element of scene.elements) {
        if (element.kind !== "entity" || !element.alive) continue
        let slot = this.#items.get(element.item)
        if (slot === undefined) {
          const mesh = buildItemMesh(element.item, this.#resources, "ground")
          slot = mesh.quadCount > 0 ? this.#quadSlot(mesh, mesh.quadCount, false) : null
          this.#items.set(element.item, slot)
        }
        if (slot) this.#drawQuads(pass, slot, element.renderTransform(pt), 1, 0.1)
      }
      if (!scene.hidePlatformShadow) {
        const { offsetX, offsetZ, size } = scene.basePlate
        this.#shadow.set({ plate: [offsetX, offsetZ, size, 0] })
        pass.draw(this.#shadow)
      }
      if (this.#gridColor) {
        const { x, z } = scene.level.bounds
        this.#grid.set({
          rect: [-GRID_MARGIN, -GRID_MARGIN, x + GRID_MARGIN, z + GRID_MARGIN],
          color: [...this.#gridColor, 1],
        })
        pass.draw(this.#grid)
      }
      this.#sorted.sort((a, b) => a.depth - b.depth)
      for (const { translucent, model, brightness } of this.#sorted) {
        if (translucent) this.#drawQuads(pass, translucent, model, brightness, 0.004)
      }
      this.#drawParticles(pass, scene, pt)
      this.#drawOutlines(pass, scene, camera.pixelsPerBlock)
    })
  }

  /** Disposes every cached drawable that samples the atlas; `encode` rebuilds them. */
  #disposeTextured(): void {
    for (const record of this.#sections.values()) {
      disposeDrawable(record.opaque)
      disposeDrawable(record.translucent)
    }
    this.#sections.clear()
    this.#sorted.length = 0
    for (const item of this.#items.values()) disposeDrawable(item ?? undefined)
    this.#items.clear()
    disposeDrawable(this.#particles)
    this.#particles = undefined
  }

  dispose(): void {
    this.#disposeTextured()
    this.#liveSections.clear()
    disposeDrawable(this.#lines)
    this.#lines = undefined
    this.#shadow.dispose()
    this.#grid.dispose()
    this.#surface.dispose()
  }

  renderItemIcon(canvas: HTMLCanvasElement, itemId: string): void {
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Unable to create a canvas for the Ponder item icon")
    const dpr = Math.min(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1)
    const width = Math.round((canvas.clientWidth || 32) * dpr)
    const height = Math.round((canvas.clientHeight || 32) * dpr)
    canvas.width = width
    canvas.height = height

    const mesh = buildItemMesh(itemId, this.#resources, "gui")
    if (mesh.quadCount === 0) return
    const scratch = canvas.ownerDocument.createElement("canvas")
    const target = surface(this.#gpu, scratch, {
      size: [width, height],
      dpr: 1,
      autoResize: false,
      alphaMode: "premultiplied",
      clearColor: [0, 0, 0, 0],
      depth: true,
    })
    // A disposed WebGPU canvas is unconfigured and loses its image. Copy the icon first.
    const geo = quadGeometry(this.#gpu, mesh, mesh.quadCount)
    const icon = draw(this.#gpu, {
      shader: blockShader,
      geometry: geo,
      blend: "alpha",
      depth: OPAQUE_DEPTH,
      set: {
        ...this.#atlasBindings,
        frame: {
          view_proj: ICON_PROJECTION,
          cam_right: [1, 0, 0, 0],
          cam_up: [0, 1, 0, 0],
          viewport: [width, height, this.#texelWidth, this.#texelHeight],
        },
        obj: { model: IDENTITY, brightness: 1, alpha_cutoff: 0.1 },
      },
    })
    try {
      renderFrame(this.#gpu, (frame) => frame.pass(target, icon))
      context.drawImage(scratch, 0, 0)
    } finally {
      icon.dispose()
      geo.destroy()
      target.dispose()
    }
  }

  #sectionRecord(scene: PonderScene, section: WorldSectionElement): SectionRecord {
    let record = this.#sections.get(section)
    if (record && record.version === section.meshVersion) return record

    const { opaque, translucent } = buildSectionMesh(
      scene.level,
      section.selection,
      this.#resources,
      section.neighbours,
    )
    const center = section.getCenter()
    if (!record) {
      record = {
        version: -1,
        center,
        centers: translucent.centers,
        model: IDENTITY,
        brightness: 1,
        depth: 0,
      }
      this.#sections.set(section, record)
    }
    const previous = record.translucent
    record.opaque = this.#updateQuadSlot(record.opaque, opaque, false)
    record.translucent = this.#updateQuadSlot(previous, translucent, true)
    record.centers = translucent.centers
    record.center = center
    record.version = section.meshVersion
    if (record.translucent !== previous) record.sort = undefined
    else if (record.sort) record.sort.depthKey.length = 0
    return record
  }

  #updateQuadSlot(
    slot: QuadSlot | undefined,
    mesh: QuadBuffer,
    translucent: boolean,
  ): QuadSlot | undefined {
    if (slot && mesh.quadCount <= slot.capacityQuads) {
      if (mesh.quadCount > 0) slot.geometry.write(mesh.vertices as Float32Array<ArrayBuffer>)
      slot.quadCount = mesh.quadCount
      return slot
    }
    if (mesh.quadCount === 0) return undefined
    disposeDrawable(slot)
    const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(mesh.quadCount)))
    return this.#quadSlot(mesh, capacity, translucent)
  }

  #quadSlot(mesh: QuadBuffer, capacity: number, translucent: boolean): QuadSlot {
    const geo = quadGeometry(this.#gpu, mesh, capacity)
    return {
      geometry: geo,
      draw: draw(this.#gpu, {
        shader: blockShader,
        geometry: geo,
        // deepslate's renderer culls backfaces, and the models rely on it:
        // zero-thickness cutouts (redstone dust, rails, plants) carry both
        // faces of one plane, which would otherwise z-fight into stripes that
        // crawl as the camera moves.
        cull: "back",
        blend: translucent ? "alpha" : undefined,
        depth: translucent ? TRANSLUCENT_DEPTH : OPAQUE_DEPTH,
        set: { frame: this.#frameUniforms, ...this.#atlasBindings },
      }),
      capacityQuads: capacity,
      quadCount: mesh.quadCount,
    }
  }

  #drawQuads(
    pass: FramePass,
    slot: QuadSlot,
    model: ModelMatrix,
    brightness: number,
    alphaCutoff: number,
  ): void {
    const obj: ObjectUniforms = { model, brightness, alpha_cutoff: alphaCutoff }
    slot.draw.set({ obj })
    pass.draw(slot.draw, { indices: slot.quadCount * 6 })
  }

  #instanceSlot(
    capacity: number,
    stride: number,
    attributes: GeometryAttributes,
    shader: typeof particleShader,
    set: Record<string, unknown>,
  ): InstanceSlot {
    const data = new Float32Array(capacity * stride)
    const geo = geometry(this.#gpu, {
      buffers: [{ data, attributes, stride: stride * 4, stepMode: "instance" }],
      vertexCount: 6,
    })
    return {
      capacity,
      data,
      geometry: geo,
      draw: draw(this.#gpu, {
        shader,
        geometry: geo,
        blend: "alpha",
        depth: TRANSLUCENT_DEPTH,
        set: { frame: this.#frameUniforms, ...set },
      }),
    }
  }

  #drawParticles(pass: FramePass, scene: PonderScene, pt: number): void {
    const { particles } = scene.particles
    if (particles.length === 0) return
    const slot = (this.#particles ??= this.#instanceSlot(
      PARTICLE_CAPACITY,
      PARTICLE_STRIDE,
      PARTICLE_ATTRIBUTES,
      particleShader,
      this.#atlasBindings,
    ))
    const { data } = slot
    let i = 0
    for (const { pos, prevPos, size, color, sprite } of particles) {
      data[i] = prevPos.x + (pos.x - prevPos.x) * pt
      data[i + 1] = prevPos.y + (pos.y - prevPos.y) * pt
      data[i + 2] = prevPos.z + (pos.z - prevPos.z) * pt
      data[i + 3] = size
      if (typeof sprite === "string") {
        data.set(this.#resources.getTextureUV(sprite), i + 4)
      } else {
        data[i + 4] = sprite.u0
        data[i + 5] = sprite.v0
        data[i + 6] = sprite.u1
        data[i + 7] = sprite.v1
      }
      data.set(color, i + 8)
      i += PARTICLE_STRIDE
    }
    slot.geometry.write(data.subarray(0, i))
    pass.draw(slot.draw, { instances: particles.length })
  }

  #drawOutlines(pass: FramePass, scene: PonderScene, pixelsPerBlock: number): void {
    const segments = scene.outliner.segments()
    if (segments.length === 0) return
    let slot = this.#lines
    if (!slot || segments.length > slot.capacity) {
      let capacity = slot?.capacity ?? LINE_CAPACITY
      while (capacity < segments.length) capacity *= 2
      disposeDrawable(slot)
      slot = this.#lines = this.#instanceSlot(
        capacity,
        LINE_STRIDE,
        LINE_ATTRIBUTES,
        lineShader,
        {},
      )
    }
    const { data } = slot
    let i = 0
    for (const { x1, y1, z1, x2, y2, z2, color, alpha, width } of segments) {
      const rgb = PONDER_PALETTE[color]
      data[i] = x1
      data[i + 1] = y1
      data[i + 2] = z1
      data[i + 3] = x2
      data[i + 4] = y2
      data[i + 5] = z2
      data[i + 6] = ((rgb >> 16) & 255) / 255
      data[i + 7] = ((rgb >> 8) & 255) / 255
      data[i + 8] = (rgb & 255) / 255
      data[i + 9] = alpha
      data[i + 10] = width * pixelsPerBlock
      i += LINE_STRIDE
    }
    slot.geometry.write(data.subarray(0, i))
    pass.draw(slot.draw, { instances: segments.length })
  }
}

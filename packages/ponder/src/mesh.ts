import { BlockState, Identifier, ItemStack } from "deepslate/core"
import {
  type Color,
  type Cull,
  ItemRenderer,
  type Mesh,
  type Quad,
  SpecialRenderers,
  type UV,
} from "deepslate/render"
import { mat4 } from "gl-matrix"

import type { PonderResources } from "./assets/resources"
import { type BlockPos, DIRECTION_NORMAL, type Direction } from "./math"
import { getSpecialMesh } from "./special-mesh"
import type { PonderBlockState } from "./world/block-state"
import type { PonderLevel } from "./world/level"
import type { Selection } from "./world/selection"

/** Floats per vertex, shared with the WebGPU vertex buffer layout. */
export const VERTEX_STRIDE_FLOATS = 15

/** WebGPU attributes for one vertex, in bytes. */
export const VERTEX_ATTRIBUTES = {
  position: { format: "float32x3", offset: 0 },
  uv: { format: "float32x2", offset: 12 },
  uv_limit: { format: "float32x4", offset: 20 },
  color: { format: "float32x3", offset: 36 },
  normal: { format: "float32x3", offset: 48 },
} as const

export interface QuadBuffer {
  /** Interleaved vertex data; four vertices per quad. */
  vertices: Float32Array
  quadCount: number
  /** Three floats per quad: the average of its four vertex positions. */
  centers: Float32Array
}

export interface SectionMesh {
  opaque: QuadBuffer
  translucent: QuadBuffer
  /** Blocks that could not be meshed; they are missing from both buffers. */
  warnings: string[]
}

export type ItemDisplay = "gui" | "ground"

const FLOATS_PER_QUAD = VERTEX_STRIDE_FLOATS * 4
const MIN_QUAD_CAPACITY = 64

const WHITE: Color = [1, 1, 1]

const FLUID_LIKE_BLOCKS: Readonly<Record<string, true>> = {
  "minecraft:water": true,
  "minecraft:lava": true,
  "minecraft:bubble_column": true,
  "minecraft:kelp": true,
  "minecraft:kelp_plant": true,
  "minecraft:seagrass": true,
  "minecraft:tall_seagrass": true,
}

/** Mirrors deepslate `BlockState.isWaterlogged`, which also counts fluids. */
function isWaterlogged(name: string, properties: Readonly<Record<string, string>>): boolean {
  return properties.waterlogged === "true" || FLUID_LIKE_BLOCKS[name] === true
}

type Vec3Tuple = readonly [number, number, number]

/**
 * Grows two typed arrays with a cursor instead of pushing per float.
 *
 * Buffers are written into place; `finish` exposes views over the used prefix.
 */
class QuadWriter {
  private vertexData: Float32Array
  private centerData: Float32Array
  private capacity: number
  private count = 0

  constructor(capacity = MIN_QUAD_CAPACITY) {
    this.capacity = capacity
    this.vertexData = new Float32Array(capacity * FLOATS_PER_QUAD)
    this.centerData = new Float32Array(capacity * 3)
  }

  pushMesh(mesh: Mesh, missing: UV): void {
    if (mesh.quads.length === 0) return
    this.ensureCapacity(mesh.quads.length)
    for (const quad of mesh.quads) this.writeQuad(quad, missing)
  }

  /** Writes one quad with explicit corners, in texture-space corner order. */
  pushFace(corners: readonly Vec3Tuple[], uv: UV, color: Color, normal: Vec3Tuple): void {
    this.ensureCapacity(1)

    const [u0, v0, u1, v1] = uv
    const textures: readonly (readonly [number, number])[] = [
      [u0, v1],
      [u1, v1],
      [u1, v0],
      [u0, v0],
    ]

    let offset = this.count * FLOATS_PER_QUAD
    let centerX = 0
    let centerY = 0
    let centerZ = 0
    for (let index = 0; index < 4; index += 1) {
      const corner = corners[index]
      offset = this.writeVertex(
        offset,
        corner[0],
        corner[1],
        corner[2],
        textures[index],
        uv,
        color,
        normal,
      )
      centerX += corner[0]
      centerY += corner[1]
      centerZ += corner[2]
    }

    const centerOffset = this.count * 3
    this.centerData[centerOffset] = centerX / 4
    this.centerData[centerOffset + 1] = centerY / 4
    this.centerData[centerOffset + 2] = centerZ / 4
    this.count += 1
  }

  finish(): QuadBuffer {
    return {
      vertices: this.vertexData.subarray(0, this.count * FLOATS_PER_QUAD),
      quadCount: this.count,
      centers: this.centerData.subarray(0, this.count * 3),
    }
  }

  private ensureCapacity(extra: number): void {
    const needed = this.count + extra
    if (needed <= this.capacity) return

    let capacity = this.capacity
    while (capacity < needed) capacity *= 2

    const vertexData = new Float32Array(capacity * FLOATS_PER_QUAD)
    vertexData.set(this.vertexData)
    const centerData = new Float32Array(capacity * 3)
    centerData.set(this.centerData)

    this.vertexData = vertexData
    this.centerData = centerData
    this.capacity = capacity
  }

  private writeQuad(quad: Quad, missing: UV): void {
    let offset = this.count * FLOATS_PER_QUAD
    let centerX = 0
    let centerY = 0
    let centerZ = 0

    const vertices = [quad.v1, quad.v2, quad.v3, quad.v4]
    for (const vertex of vertices) {
      const position = vertex.pos
      const texture = vertex.texture ?? [missing[0], missing[1]]
      const limit = vertex.textureLimit ?? missing
      const color = vertex.color ?? WHITE
      const normal = vertex.normal

      offset = this.writeVertex(
        offset,
        position.x,
        position.y,
        position.z,
        texture,
        limit,
        color,
        normal ? [normal.x, normal.y, normal.z] : [0, 1, 0],
      )
      centerX += position.x
      centerY += position.y
      centerZ += position.z
    }

    const centerOffset = this.count * 3
    this.centerData[centerOffset] = centerX / 4
    this.centerData[centerOffset + 1] = centerY / 4
    this.centerData[centerOffset + 2] = centerZ / 4
    this.count += 1
  }

  private writeVertex(
    offset: number,
    x: number,
    y: number,
    z: number,
    uv: readonly [number, number],
    limit: UV,
    color: Color,
    normal: Vec3Tuple,
  ): number {
    const data = this.vertexData
    data[offset] = x
    data[offset + 1] = y
    data[offset + 2] = z
    data[offset + 3] = uv[0]
    data[offset + 4] = uv[1]
    data[offset + 5] = limit[0]
    data[offset + 6] = limit[1]
    data[offset + 7] = limit[2]
    data[offset + 8] = limit[3]
    data[offset + 9] = color[0]
    data[offset + 10] = color[1]
    data[offset + 11] = color[2]
    data[offset + 12] = normal[0]
    data[offset + 13] = normal[1]
    data[offset + 14] = normal[2]
    return offset + VERTEX_STRIDE_FLOATS
  }
}

/**
 * Meshes every block of `selection` for one world section.
 *
 * Culling follows deepslate's chunk builder, with one change: only positions in
 * `neighbours`, by default the same selection, can hide a face, so sections
 * meshed separately never lose the boundary faces they need when they are
 * displayed apart.
 */
export function buildSectionMesh(
  level: PonderLevel,
  selection: Selection,
  resources: PonderResources,
  neighbours = selection,
): SectionMesh {
  const opaque = new QuadWriter()
  const translucent = new QuadWriter()
  const warnings: string[] = []
  const missing = missingUv(resources)

  for (const pos of selection) {
    const block = level.getBlock(pos)
    if (!block) continue

    const state = block.state
    const info = resources.getBlock(state.name)
    if (!info) continue

    const name = Identifier.parse(state.name)
    const properties: Record<string, string> = { ...info.defaults, ...state.properties }

    try {
      const cull: Cull = {
        up: needsCull(level, neighbours, resources, pos, state, "up"),
        down: needsCull(level, neighbours, resources, pos, state, "down"),
        north: needsCull(level, neighbours, resources, pos, state, "north"),
        south: needsCull(level, neighbours, resources, pos, state, "south"),
        west: needsCull(level, neighbours, resources, pos, state, "west"),
        east: needsCull(level, neighbours, resources, pos, state, "east"),
      }

      const translation = mat4.fromTranslation(mat4.create(), [pos.x, pos.y, pos.z])
      const flags = resources.getBlockFlags(name)
      const target = flags?.semi_transparent ? translucent : opaque

      const definition = resources.getBlockDefinition(name)
      if (definition) {
        appendMesh(
          target,
          definition.getMesh(name, properties, resources, resources, cull),
          translation,
          missing,
        )
      }

      // deepslate adds its own water for waterlogged states, culled as if it
      // were the host block. Suppress that copy and add the water below, where
      // it can be culled against neighbouring fluids instead.
      const waterlogged = properties.waterlogged === "true"
      const specialState =
        waterlogged && state.name !== "minecraft:water"
          ? withoutWaterlogged(state)
          : state.toDeepslate()
      appendMesh(
        target,
        getSpecialMesh(specialState, block.nbt, resources, cull),
        translation,
        missing,
      )

      if (waterlogged && state.name !== "minecraft:water") {
        const waterCull: Cull = {
          up: needsWaterCull(level, neighbours, pos, "up"),
          down: needsWaterCull(level, neighbours, pos, "down"),
          north: needsWaterCull(level, neighbours, pos, "north"),
          south: needsWaterCull(level, neighbours, pos, "south"),
          west: needsWaterCull(level, neighbours, pos, "west"),
          east: needsWaterCull(level, neighbours, pos, "east"),
        }
        const water = SpecialRenderers.getBlockMesh(
          new BlockState(Identifier.parse("minecraft:water"), { level: "0" }),
          undefined,
          resources,
          waterCull,
        )
        appendMesh(translucent, water, translation, missing)
      }

      const breakingStage = level.breakingProgress.get(pos.key())
      if (breakingStage !== undefined) {
        const stageTexture = Identifier.parse(`minecraft:block/destroy_stage_${breakingStage}`)
        pushBreakingOverlay(translucent, pos, resources.getTextureUV(stageTexture))
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      warnings.push(`Failed to mesh block '${state.name}' at ${pos.key()}: ${message}`)
    }
  }

  return { opaque: opaque.finish(), translucent: translucent.finish(), warnings }
}

/** Meshes an item in model units (0..16), ready for the item display transform. */
export function buildItemMesh(
  itemId: string,
  resources: PonderResources,
  display: ItemDisplay,
): QuadBuffer {
  const mesh = ItemRenderer.getItemMesh(new ItemStack(Identifier.parse(itemId), 1), resources, {
    display_context: display,
  })
  mesh.computeNormals()

  const writer = new QuadWriter()
  writer.pushMesh(mesh, missingUv(resources))
  return writer.finish()
}

/**
 * Appends a block's mesh after moving it into world coordinates and deriving
 * vertex normals. Meshes are per-block, so mutating them here is safe.
 */
function appendMesh(writer: QuadWriter, mesh: Mesh, translation: mat4, missing: UV): void {
  if (mesh.isEmpty()) return
  mesh.transform(translation)
  mesh.computeNormals()
  writer.pushMesh(mesh, missing)
}

function missingUv(resources: PonderResources): UV {
  const { width, height } = resources.atlasSize
  return [0, 0, 16 / width, 16 / height]
}

function withoutWaterlogged(state: PonderBlockState): BlockState {
  const deepslate = state.toDeepslate()
  const properties = { ...deepslate.getProperties() }
  delete properties.waterlogged
  return new BlockState(deepslate.getName(), properties)
}

function neighborOf(level: PonderLevel, selection: Selection, pos: BlockPos, direction: Direction) {
  const normal = DIRECTION_NORMAL[direction]
  const neighborPos = pos.offset(normal[0], normal[1], normal[2])
  if (!selection.test(neighborPos)) return null
  return level.getBlock(neighborPos)
}

function needsCull(
  level: PonderLevel,
  selection: Selection,
  resources: PonderResources,
  pos: BlockPos,
  state: PonderBlockState,
  direction: Direction,
): boolean {
  const neighbor = neighborOf(level, selection, pos, direction)
  if (!neighbor) return false

  const neighborState = neighbor.state
  const neighborFlags = resources.getBlockFlags(Identifier.parse(neighborState.name))

  if (state.name === neighborState.name && neighborFlags?.self_culling) return true

  const fluidLike = FLUID_LIKE_BLOCKS[state.name] === true
  if (neighborFlags?.opaque) {
    return !(direction === "up" && fluidLike)
  }
  return fluidLike && isWaterlogged(neighborState.name, neighborState.properties)
}

function needsWaterCull(
  level: PonderLevel,
  selection: Selection,
  pos: BlockPos,
  direction: Direction,
): boolean {
  const neighbor = neighborOf(level, selection, pos, direction)
  if (!neighbor) return false
  return isWaterlogged(neighbor.state.name, neighbor.state.properties)
}

function pushBreakingOverlay(writer: QuadWriter, pos: BlockPos, uv: UV): void {
  const x0 = pos.x - 0.002
  const y0 = pos.y - 0.002
  const z0 = pos.z - 0.002
  const x1 = pos.x + 1.002
  const y1 = pos.y + 1.002
  const z1 = pos.z + 1.002

  // Corner order mirrors deepslate's block model faces, so the full texture
  // box maps onto each face the same way it does for model elements.
  const faces: readonly (readonly [readonly Vec3Tuple[], Vec3Tuple])[] = [
    [
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      [0, 1, 0],
    ],
    [
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
    ],
    [
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
    ],
    [
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      [0, 0, -1],
    ],
    [
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      [1, 0, 0],
    ],
    [
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
    ],
  ]

  for (const [corners, normal] of faces) {
    writer.pushFace(corners, uv, WHITE, normal)
  }
}

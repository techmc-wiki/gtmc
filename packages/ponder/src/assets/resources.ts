import type { Identifier } from "deepslate/core"
import { NbtString } from "deepslate/nbt"
import {
  BlockDefinition,
  type BlockFlags,
  BlockModel,
  ItemModel,
  type ItemRendererResources,
  type Resources,
  type UV,
} from "deepslate/render"

import type { BlockInfo, BlockRegistry } from "../world/block-state"

export interface PonderResourcesJson {
  version: 1
  atlas: { width: number; height: number }
  textures: Record<string, UV>
  blockstates: Record<string, unknown>
  models: Record<string, unknown>
  items: Record<string, unknown>
  blocks: Record<string, BlockInfo>
  particles: Record<string, string[]>
}

export interface PonderResources extends Resources, ItemRendererResources, BlockRegistry {
  readonly atlasSize: Readonly<PonderResourcesJson["atlas"]>
  /** Accepts sprite ids as well as identifiers so renderers can look up baked UVs by name. */
  getTextureUV(id: Identifier | string): UV
  getParticleSprites(typeId: string): string[]
}

function readBlockModel(data: unknown): BlockModel {
  const { textures, display, elements, ...model } = data as {
    textures?: Record<string, unknown>
    display?: Record<string, unknown>
    elements?: unknown[]
    [key: string]: unknown
  }
  // Deepslate mutates these containers when inheriting data or generating item layers.
  return BlockModel.fromJson({
    ...model,
    textures: textures && { ...textures },
    display: display && structuredClone(display),
    elements: elements && [...elements],
  })
}

export function createPonderResources(json: PonderResourcesJson): PonderResources {
  const blockDefinitions = new Map<string, BlockDefinition>()
  const blockModels = new Map<string, BlockModel>()
  const itemModels = new Map<string, ItemModel>()
  const blockFlags = new Map<string, BlockFlags>()
  const flattening = new Set<string>()
  const missingUv: UV = [0, 0, 16 / json.atlas.width, 16 / json.atlas.height]

  return {
    atlasSize: json.atlas,
    getBlockDefinition(id) {
      const name = id.toString()
      const cached = blockDefinitions.get(name)
      if (cached) return cached
      const data = json.blockstates[name]
      if (data === undefined) return null
      const definition = BlockDefinition.fromJson(data)
      blockDefinitions.set(name, definition)
      return definition
    },
    getBlockModel(id) {
      const name = id.toString()
      // Deepslate calls flatten again on the returned parent, so omit a cyclic parent.
      if (flattening.has(name)) return null
      const cached = blockModels.get(name)
      if (cached) return cached
      const data = json.models[name]
      if (data === undefined) return null
      const model = readBlockModel(data)
      blockModels.set(name, model)
      flattening.add(name)
      try {
        model.flatten(this)
      } catch (error) {
        blockModels.delete(name)
        throw error
      } finally {
        flattening.delete(name)
      }
      return model
    },
    getTextureUV(id: Identifier | string) {
      return json.textures[id.toString()] ?? missingUv
    },
    getTextureAtlas(): never {
      throw new Error(
        "Ponder uploads the atlas image directly; deepslate WebGL renderers are not used",
      )
    },
    getBlockFlags(id) {
      const name = id.toString()
      const cached = blockFlags.get(name)
      if (cached) return cached
      const flags = json.blocks[name]?.flags
      if (!flags) return null
      const result = {
        opaque: flags.opaque,
        semi_transparent: flags.semiTransparent,
        self_culling: flags.selfCulling,
      }
      blockFlags.set(name, result)
      return result
    },
    getBlockProperties(id) {
      return json.blocks[id.toString()]?.properties ?? null
    },
    getDefaultBlockProperties(id) {
      return json.blocks[id.toString()]?.defaults ?? null
    },
    getItemModel(id) {
      const name = id.toString()
      const cached = itemModels.get(name)
      if (cached) return cached
      const data = json.items[name]
      if (data === undefined) return null
      const model = ItemModel.fromJson(data)
      itemModels.set(name, model)
      return model
    },
    getItemComponents(id: Identifier) {
      return new Map([["minecraft:item_model", new NbtString(id.toString())]])
    },
    getBlock(name) {
      return json.blocks[name.includes(":") ? name : `minecraft:${name}`] ?? null
    },
    getParticleSprites(typeId) {
      return json.particles[typeId.includes(":") ? typeId : `minecraft:${typeId}`] ?? []
    },
  }
}

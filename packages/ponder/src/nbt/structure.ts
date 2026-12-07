import { type NbtCompound, NbtFile, type NbtList } from "deepslate/nbt"

import { PonderError } from "../errors"
import { BlockPos } from "../math"
import {
  AIR_BLOCKS,
  type BlockRegistry,
  PonderBlockState,
  parseBlockState,
} from "../world/block-state"

export interface StructureBlock {
  readonly pos: BlockPos
  readonly state: PonderBlockState
  readonly nbt?: NbtCompound
}

export interface StructureTemplate {
  readonly size: BlockPos
  readonly blocks: StructureBlock[]
  /** Distinct ids of palette entries that are not known vanilla blocks. */
  readonly unknownBlocks: string[]
  /** Number of structure entities that are not represented by blocks. */
  readonly ignoredEntityCount: number
}

/**
 * Reads a vanilla structure-block file (uncompressed, gzip or zlib; `NbtFile.read`
 * detects the compression from the magic bytes).
 *
 * Air-like blocks are omitted from `blocks`, block entity NBT is kept as-is, and
 * states are parsed leniently so structures containing modded blocks still load.
 */
export function readStructure(bytes: Uint8Array, registry: BlockRegistry): StructureTemplate {
  const root = NbtFile.read(bytes).root

  const sizeTag = root.get("size")
  if (!sizeTag?.isList() || sizeTag.length !== 3) {
    throw new PonderError("Structure is missing a 'size' list of three integers")
  }
  const size = new BlockPos(
    Math.trunc(sizeTag.getNumber(0)),
    Math.trunc(sizeTag.getNumber(1)),
    Math.trunc(sizeTag.getNumber(2)),
  )

  const palette = resolvePalette(root)
  const unknownBlocks = new Set<string>()
  const blocks: StructureBlock[] = []

  const blocksTag = root.get("blocks")
  if (blocksTag !== undefined && !blocksTag.isList()) {
    throw new PonderError("Structure 'blocks' entry is not a list")
  }

  if (blocksTag?.isList()) {
    for (let i = 0; i < blocksTag.length; i += 1) {
      const entry = blocksTag.get(i)
      if (!entry?.isCompound()) {
        throw new PonderError(`Structure block entry ${i} is not a compound`)
      }

      const posTag = entry.get("pos")
      if (!posTag?.isList() || posTag.length !== 3) {
        throw new PonderError(`Structure block entry ${i} has an invalid 'pos'`)
      }
      const pos = new BlockPos(
        Math.trunc(posTag.getNumber(0)),
        Math.trunc(posTag.getNumber(1)),
        Math.trunc(posTag.getNumber(2)),
      )

      if (!entry.hasNumber("state")) {
        throw new PonderError(`Structure block entry ${i} is missing its palette 'state'`)
      }
      const paletteIndex = Math.trunc(entry.getNumber("state"))
      const paletteEntry = palette.get(paletteIndex)
      if (paletteIndex < 0 || !paletteEntry?.isCompound()) {
        throw new PonderError(
          `Structure block entry ${i} references out-of-range palette index ${paletteIndex}`,
        )
      }

      const state = parsePaletteState(paletteEntry, registry)
      if (AIR_BLOCKS.has(state.name)) continue
      if (state.unknown) unknownBlocks.add(state.name)

      const block: { pos: BlockPos; state: PonderBlockState; nbt?: NbtCompound } = { pos, state }
      if (entry.hasCompound("nbt")) block.nbt = entry.getCompound("nbt")
      blocks.push(block)
    }
  }

  const entitiesTag = root.get("entities")

  return {
    size,
    blocks,
    unknownBlocks: [...unknownBlocks],
    ignoredEntityCount: entitiesTag?.isList() ? entitiesTag.length : 0,
  }
}

function resolvePalette(root: NbtCompound): NbtList {
  const single = root.get("palette")
  if (single?.isList()) return single

  const palettes = root.get("palettes")
  if (palettes?.isList()) {
    const first = palettes.get(0)
    if (first?.isList()) return first
  }

  throw new PonderError("Structure is missing a block palette")
}

function parsePaletteState(entry: NbtCompound, registry: BlockRegistry): PonderBlockState {
  const rawName = entry.getString("Name")
  if (!rawName) throw new PonderError("Structure palette entry is missing its 'Name'")
  const name = rawName.includes(":") ? rawName : `minecraft:${rawName}`

  const properties: Record<string, string> = {}
  if (entry.hasCompound("Properties")) {
    entry.getCompound("Properties").forEach((key, value) => {
      properties[key] = value.getAsString()
    })
  }

  // A structure may come from a world with modded blocks, but scenes only
  // render vanilla; keep those entries as unknown placeholders.
  if (!name.startsWith("minecraft:")) return new PonderBlockState(name, properties, true)

  const entries = Object.entries(properties)
  const id =
    entries.length > 0
      ? `${name}[${entries.map(([key, value]) => `${key}=${value}`).join(",")}]`
      : name
  return parseBlockState(id, registry, { allowUnknown: true })
}

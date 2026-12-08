import type {
  BlockPos as DeepslateBlockPos,
  BlockState as DeepslateBlockState,
  StructureProvider,
} from "deepslate/core"
import { NbtCompound, RawDataInput, RawDataOutput } from "deepslate/nbt"

import { type BlockPos, type BlockPosLike, toBlockPos } from "../math"
import type { StructureBlock, StructureTemplate } from "../nbt/structure"
import { AIR_BLOCKS, type PonderBlockState } from "./block-state"

export interface LevelBlock {
  pos: BlockPos
  state: PonderBlockState
  nbt?: NbtCompound
}

interface DeepslateStructureBlock {
  pos: DeepslateBlockPos
  state: DeepslateBlockState
  nbt?: NbtCompound
}

/**
 * The mutable copy of a structure that a Ponder scene script edits.
 *
 * `PonderBlockState` is immutable, so states are shared with the template; block
 * entity NBT is mutable and is always cloned, so template and level never share it.
 */
export class PonderLevel {
  bounds: BlockPos
  readonly breakingProgress = new Map<string, number>()
  /** Called with the position after every block mutation. */
  onChange: (pos: BlockPos) => void = () => {}

  /** deepslate `StructureProvider` adapter over the current level contents. */
  readonly structureProvider: StructureProvider

  private readonly store = new Map<string, LevelBlock>()
  private readonly templateBlocks = new Map<string, StructureBlock>()

  constructor(source: BlockPosLike | StructureTemplate = [0, 0, 0]) {
    this.structureProvider = {
      getSize: () => this.getSize(),
      getBlocks: () => this.getBlocks(),
      getBlock: (pos) => {
        const block = this.getBlock([pos[0], pos[1], pos[2]])
        return block ? toDeepslateStructureBlock(block) : null
      },
    }

    if (isStructureTemplate(source)) {
      this.bounds = source.size
      this.reset(source)
    } else {
      this.bounds = toBlockPos(source)
    }
  }

  /** Reloads the level from a template, including a fresh copy of all block entity NBT. */
  reset(template: StructureTemplate): void {
    this.bounds = template.size
    this.store.clear()
    this.templateBlocks.clear()
    this.breakingProgress.clear()

    for (const block of template.blocks) {
      const key = block.pos.key()
      this.templateBlocks.set(key, block)

      const entry: LevelBlock = { pos: block.pos, state: block.state }
      if (block.nbt) entry.nbt = cloneNbtCompound(block.nbt)
      this.store.set(key, entry)
    }
  }

  getBlock(pos: BlockPosLike): LevelBlock | null {
    return this.store.get(toBlockPos(pos).key()) ?? null
  }

  setBlock(pos: BlockPosLike, state: PonderBlockState | null, nbt?: NbtCompound): void {
    const target = toBlockPos(pos)
    const key = target.key()

    if (!state || AIR_BLOCKS.has(state.name)) {
      this.store.delete(key)
    } else {
      const entry: LevelBlock = { pos: target, state }
      if (nbt) entry.nbt = cloneNbtCompound(nbt)
      this.store.set(key, entry)
    }

    this.onChange(target)
  }

  isInside(pos: BlockPosLike): boolean {
    const { x, y, z } = toBlockPos(pos)
    return x >= 0 && y >= 0 && z >= 0 && x < this.bounds.x && y < this.bounds.y && z < this.bounds.z
  }

  blocks(): LevelBlock[] {
    return [...this.store.values()]
  }

  /** The original template entry for a position, used to restore blocks. */
  templateBlock(pos: BlockPosLike): StructureBlock | null {
    return this.templateBlocks.get(toBlockPos(pos).key()) ?? null
  }

  getSize(): DeepslateBlockPos {
    return [this.bounds.x, this.bounds.y, this.bounds.z]
  }

  getBlocks(): DeepslateStructureBlock[] {
    return this.blocks().map(toDeepslateStructureBlock)
  }
}

function toDeepslateStructureBlock(block: LevelBlock): DeepslateStructureBlock {
  const entry: DeepslateStructureBlock = {
    pos: [block.pos.x, block.pos.y, block.pos.z],
    state: block.state.toDeepslate(),
  }
  if (block.nbt) entry.nbt = block.nbt
  return entry
}

function cloneNbtCompound(nbt: NbtCompound): NbtCompound {
  const output = new RawDataOutput()
  nbt.toBytes(output)
  return NbtCompound.fromBytes(new RawDataInput(output.getData()))
}

function isStructureTemplate(value: BlockPosLike | StructureTemplate): value is StructureTemplate {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "blocks" in value &&
    "size" in value
  )
}

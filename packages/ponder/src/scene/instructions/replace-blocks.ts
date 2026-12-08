import type { NbtCompound } from "deepslate/nbt"

import { type BlockPos, toBlockPos } from "../../math"
import {
  parseBlockState,
  AIR_BLOCKS,
  type BlockStateLike,
  type PonderBlockState,
} from "../../world/block-state"
import type { Selection } from "../../world/selection"
import { WorldSectionElement } from "../elements/world-section"
import { PonderInstruction } from "../instruction"
import type { PonderScene } from "../scene"

export type ReplaceBlockFunction = (
  state: PonderBlockState | null,
  pos: BlockPos,
) => BlockStateLike | null

/** Supplies the block entity data for a replacement position. */
export type ReplaceBlockNbtFunction = (pos: BlockPos) => NbtCompound | undefined

/**
 * One-shot block replacement over a selection.
 *
 * The callback receives the current state (or `null` for air) and returns the
 * replacement, `null` meaning air. Changed positions redraw every section that
 * contains them. When `nbt` is omitted, state-only changes keep the existing
 * block entity data; otherwise its result is used verbatim (so template
 * restores can clear or replace it).
 */
export class ReplaceBlocksInstruction extends PonderInstruction {
  private done = false

  constructor(
    private readonly selection: Selection,
    private readonly replace: ReplaceBlockFunction,
    private readonly replaceAir: boolean,
    private readonly spawnParticles: boolean,
    private readonly nbt?: ReplaceBlockNbtFunction,
  ) {
    super()
  }

  override isComplete(): boolean {
    return this.done
  }

  override tick(scene: PonderScene): void {
    this.done = true

    const changed: BlockPos[] = []
    for (const position of this.selection) {
      const pos = toBlockPos(position)
      if (!scene.level.isInside(pos)) continue

      const oldBlock = scene.level.getBlock(pos)
      const oldState = oldBlock?.state ?? null
      if (!this.replaceAir && (oldState === null || AIR_BLOCKS.has(oldState.name))) continue

      const result = this.replace(oldState, pos)
      const next =
        typeof result === "string"
          ? parseBlockState(result, scene.resources, { allowUnknown: false })
          : result
      // State-only edits keep the block entity data, like a vanilla state update.
      const keepNbt = this.nbt
        ? this.nbt(pos)
        : oldBlock && oldState && next && next.name === oldState.name
          ? oldBlock.nbt
          : undefined
      scene.level.setBlock(pos, next, keepNbt)
      if (this.spawnParticles && oldState) scene.particles.spawnDestroyEffect(pos, oldState)
      changed.push(pos)
    }

    this.redrawChangedSections(scene, changed)
  }

  override reset(): void {
    this.done = false
  }

  private redrawChangedSections(scene: PonderScene, changed: readonly BlockPos[]): void {
    if (changed.length === 0) return

    for (const element of scene.elements) {
      if (!(element instanceof WorldSectionElement)) continue
      if (changed.some((pos) => element.selection.test(pos))) element.queueRedraw()
    }
  }
}

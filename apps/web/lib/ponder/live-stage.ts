import { emitBranch, LEAD_TICKS, templateFromCells } from "@gtmc/microtiming/ponder"
import type { Preview } from "@gtmc/microtiming/runtime"
import type { Change, Core, LiveManifest, Step } from "@gtmc/microtiming/wire"
import {
  BlockPos,
  parseBlockState,
  type PonderStoryBoard,
  Selection,
  WorldSectionElement,
} from "@gtmc/ponder"

import type { PonderPlayer } from "./render/player"
import type { PonderSceneSource } from "./render/source"

type Bounds = LiveManifest["bounds"]

export interface LiveStage {
  apply(changes: readonly Change[]): void
  load(cells: readonly Change[]): void
  showEvent(
    cells: readonly Change[],
    core: Core,
    steps: readonly Step[],
    paced: ReadonlySet<number>,
    locale: string,
  ): void
}

/** On the live stage a moving piston is already at its destination. */
function* displayCells(cells: readonly Change[]): Iterable<Change> {
  for (const cell of cells) {
    yield cell.renderData ? { pos: cell.pos, state: cell.renderData.pushedState } : cell
  }
}

const liveBoard: PonderStoryBoard = {
  schematic: "",
  program(builder, util) {
    builder.removeShadow()
    builder.usePerspective()
    builder.world().showIndependentSectionImmediately(util.select().everywhere())
  },
}

export function liveStageSource(
  key: string,
  cells: readonly Change[],
  bounds: Bounds,
): PonderSceneSource {
  return {
    key,
    async load(resources) {
      return {
        storyBoards: [liveBoard],
        templates: [templateFromCells(displayCells(cells), bounds, resources)],
      }
    },
  }
}

/** Drawn in place of blocks and states the renderer does not know. */
const PLACEHOLDER = "minecraft:light_gray_concrete"
/**
 * Edge of the boxes a preview is meshed in, as in the game. A single mesh of a large schematic can
 * exceed the GPU's buffer limit.
 */
const SECTION_SIZE = 16

/** A schematic before any simulation. Unlike `liveStageSource`, it accepts any block. */
export function previewStageSource(
  key: string,
  { cells, bounds }: Pick<Preview, "cells" | "bounds">,
): PonderSceneSource {
  return {
    key,
    async load(resources) {
      const template = templateFromCells(cells, bounds, resources, PLACEHOLDER)
      const board: PonderStoryBoard = {
        schematic: "",
        program(builder) {
          builder.removeShadow()
          builder.usePerspective()
          // `everywhere()` would also list all the empty space between distant regions.
          const filled = new Selection(template.blocks.map(({ pos }) => pos))
          const boxes = new Map<string, BlockPos[]>()
          for (const pos of filled) {
            const corner = [pos.x, pos.y, pos.z].map((v) => Math.floor(v / SECTION_SIZE)).join()
            const box = boxes.get(corner)
            if (box) box.push(pos)
            else boxes.set(corner, [pos])
          }
          for (const box of boxes.values()) {
            builder.world().showIndependentSectionImmediately(new Selection(box), filled)
          }
        },
      }
      return { storyBoards: [board], templates: [template] }
    },
  }
}

export function liveStage(player: PonderPlayer, bounds: Bounds): LiveStage {
  const scene = player.getScene()
  const setup = () => {
    // Run the one-shot section setup. Ponder's clock never owns this scene.
    scene.tick()
    scene.finished = false
    return scene.elements.find(
      (element): element is WorldSectionElement =>
        element instanceof WorldSectionElement && element !== scene.baseSection,
    )!
  }
  let section = setup()
  const [x, y, z] = bounds.min
  let eventIndex: number | undefined

  return {
    apply(changes: readonly Change[]) {
      if (!changes.length) return
      for (const { pos, state, renderData } of changes) {
        const name = renderData?.pushedState ?? state
        scene.level.setBlock(
          new BlockPos(pos[0] - x, pos[1] - y, pos[2] - z),
          name === null ? null : parseBlockState(name, scene.resources),
        )
      }
      section.queueRedraw()
      player.invalidate()
    },
    load(cells: readonly Change[]) {
      if (player.getScene() !== scene) {
        player.setIndex(0, { keepCamera: true })
        section = setup()
      }
      scene.level.reset(templateFromCells(displayCells(cells), bounds, scene.resources))
      section.queueRedraw()
      player.invalidate()
    },
    showEvent(
      cells: readonly Change[],
      core: Core,
      steps: readonly Step[],
      paced: ReadonlySet<number>,
      locale: string,
    ) {
      const template = templateFromCells(displayCells(cells), bounds, scene.resources)
      const board: PonderStoryBoard = {
        schematic: "",
        program(builder, util) {
          emitBranch(builder, util, core, steps, "event", locale, [], [], bounds.min, paced)
        },
      }
      if (eventIndex === undefined) eventIndex = player.addScene(board, template)
      else {
        player.setIndex(0, { keepCamera: true })
        player.replaceInactiveScene(eventIndex, board, template)
      }
      player.setIndex(eventIndex, { keepCamera: true })
      player.seek(LEAD_TICKS)
    },
  }
}

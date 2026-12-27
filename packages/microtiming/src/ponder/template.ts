import {
  BlockPos,
  type PonderBlockState,
  parseBlockState,
  type PonderResources,
  type StructureBlock,
  type StructureTemplate,
} from "@gtmc/ponder"

import type { Change, Pos } from "../wire"
import type { SimPublication } from "./publication"

/**
 * Builds the scene template for a node from its snapshot cells.
 *
 * Positions are simulation coordinates, rebased onto the manifest bounds so the
 * scene's level covers exactly the simulated region. Missing snapshots (nodes
 * published as the blueprint itself) fail here rather than silently rendering
 * the wrong state.
 */
export function templateOf(
  publication: SimPublication,
  nodeId: string,
  resources: PonderResources,
): StructureTemplate {
  const cells = publication.nodeCells.get(nodeId)
  if (cells === undefined) {
    throw new Error(`publication at ${publication.root}: snapshot for node ${nodeId} is missing`)
  }

  return templateFromCells(cells, publication.manifest.bounds, resources)
}

/** A state `resources` cannot draw throws, or becomes the `placeholder` block when there is one. */
export function templateFromCells(
  cells: Iterable<Change>,
  { min, max }: { min: Pos; max: Pos },
  resources: PonderResources,
  placeholder?: string,
): StructureTemplate {
  const states = new Map<string, PonderBlockState>()
  const parse = (name: string) => {
    try {
      return parseBlockState(name, resources)
    } catch (error) {
      if (placeholder === undefined) throw error
      return parseBlockState(placeholder, resources)
    }
  }
  const blocks: StructureBlock[] = []
  for (const cell of cells) {
    if (cell.state === null) continue
    let state = states.get(cell.state)
    if (!state) states.set(cell.state, (state = parse(cell.state)))
    blocks.push({
      pos: new BlockPos(cell.pos[0] - min[0], cell.pos[1] - min[1], cell.pos[2] - min[2]),
      state,
    })
  }

  return {
    size: new BlockPos(max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1),
    blocks,
    unknownBlocks: [],
    ignoredEntityCount: 0,
  }
}

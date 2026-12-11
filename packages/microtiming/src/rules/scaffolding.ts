import { spawnFromBlock } from "../entity/falling-block"
import type { Box } from "../entity/types"
import type { Pos } from "../wire"
import { offset } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { HORIZONTAL } from "./redstone"
import type { BlockTypeDef, RuleWorld } from "./registry"
import { scheduleWaterloggedTick } from "./water"

const ID = "minecraft:scaffolding"
const MAX_DISTANCE = 7
const ABOVE_EPSILON = Math.fround(1e-5)
const EMPTY: readonly Box[] = []
// ScaffoldingBlock's two-unit top and corner posts share an eighth-block voxel grid.
const NORMAL_OUTLINE_SHAPE: readonly Box[] = (() => {
  const boxes: Box[] = []
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      for (let z = 0; z < 8; z++) {
        if (y === 7 || ((x === 0 || x === 7) && (z === 0 || z === 7))) {
          boxes.push([x / 8, y / 8, z / 8, (x + 1) / 8, (y + 1) / 8, (z + 1) / 8])
        }
      }
    }
  }
  return boxes
})()
const COLLISION_SHAPE: readonly Box[] = [[0, 0, 0, 1, 1 / 8, 1]]

function calculateDistance(w: RuleWorld, pos: Pos, below: Pos): number {
  const support = w.getState(below)
  let distance = MAX_DISTANCE
  if (w.states.typeOf(support).id === ID) {
    distance = Number(w.states.prop(support, "distance"))
  } else if (w.isSideSolidFullSquare(below, "up", support)) {
    return 0
  }
  for (const direction of HORIZONTAL) {
    const neighbor = w.getState(offset(pos, direction))
    if (w.states.typeOf(neighbor).id !== ID) continue
    distance = Math.min(distance, Number(w.states.prop(neighbor, "distance")) + 1)
    if (distance === 1) break
  }
  return distance
}

export const scaffolding: BlockTypeDef = {
  id: ID,
  behavior: {
    onBlockAdded(w, pos, state) {
      w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
    },
    getStateForNeighborUpdate(w, pos, state) {
      scheduleWaterloggedTick(w, pos, state)
      w.scheduleBlockTick(pos, w.states.typeOf(state), 1)
      return state
    },
    scheduledTick(w, pos, state) {
      const below = offset(pos, "down")
      const distance = calculateDistance(w, pos, below)
      const bottom = distance > 0 && w.states.typeOf(w.getState(below)).id !== ID
      const next = w.states.with(
        w.states.with(state, "distance", String(distance)),
        "bottom",
        String(bottom),
      )
      if (distance === MAX_DISTANCE) {
        if (w.states.prop(state, "distance") === String(MAX_DISTANCE)) spawnFromBlock(w, pos, next)
        else w.breakBlock(pos, true, 512)
      } else if (next !== state) {
        w.setBlockState(pos, next, NOTIFY_ALL)
      }
    },
    canPlaceAt: (w, pos) => calculateDistance(w, pos, offset(pos, "down")) < MAX_DISTANCE,
    collisionShape(w, [, y], state, entity) {
      if (entity === null || entity.kind === "obstacle") return EMPTY
      // EntityShapeContext#isAbove tests the entity's feet; no simulated entity is descending.
      if (entity.pos[1] > y + 1 - ABOVE_EPSILON) return NORMAL_OUTLINE_SHAPE
      return entity.pos[1] > y - ABOVE_EPSILON &&
        w.states.prop(state, "distance") !== "0" &&
        w.states.prop(state, "bottom") === "true"
        ? COLLISION_SHAPE
        : EMPTY
    },
  },
}

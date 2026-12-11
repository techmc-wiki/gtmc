import type { Pos } from "../wire"
import { offset } from "../world/geometry"
import { NOTIFY_LISTENERS } from "../world/world"
import { MaterialField, MaterialFlag } from "./materials"
import type { BlockBehavior, BlockTypeDef, RuleWorld, StateDef, StateId } from "./registry"

const BUBBLE_COLUMN = "minecraft:bubble_column"
const MAGMA_BLOCK = "minecraft:magma_block"
const SOUL_SAND = "minecraft:soul_sand"
const WATER = "minecraft:water"

function isStillWater({ type, material }: StateDef): boolean {
  const fluid = material[MaterialField.fluid]
  return type.id === BUBBLE_COLUMN || (type.id === WATER && fluid?.[0] === 8 && !fluid[1])
}

function getBubbleState(w: RuleWorld, source: StateId): StateId {
  switch (w.states.typeOf(source).id) {
    case BUBBLE_COLUMN:
      return source
    case SOUL_SAND:
      return w.states.parse("minecraft:bubble_column[drag=false]")
    case MAGMA_BLOCK:
      return w.states.parse("minecraft:bubble_column[drag=true]")
    default:
      return w.states.parse("minecraft:water[level=0]")
  }
}

function update(w: RuleWorld, pos: Pos, state: StateId, source: StateId): void {
  if (!isStillWater(w.states.get(state))) return
  const next = getBubbleState(w, source)
  // BubbleColumnBlock#update climbs even if the initial cell was already correct.
  w.setBlockState(pos, next, NOTIFY_LISTENERS)
  for (let above = offset(pos, "up"); isStillWater(w.states.get(w.getState(above)));) {
    if (!w.setBlockState(above, next, NOTIFY_LISTENERS)) return
    above = offset(above, "up")
  }
}

const bubbleSource: BlockBehavior = {
  onBlockAdded(w, pos, state) {
    w.scheduleBlockTick(pos, w.states.typeOf(state), 20)
  },
  getStateForNeighborUpdate(w, pos, state, direction, neighbor) {
    if (direction === "up" && w.states.typeOf(neighbor).id === WATER) {
      w.scheduleBlockTick(pos, w.states.typeOf(state), 20)
    }
    return state
  },
  scheduledTick(w, pos, state) {
    const above = offset(pos, "up")
    update(w, above, w.getState(above), state)
  },
}

function canPlaceAt(w: RuleWorld, pos: Pos): boolean {
  const below = w.states.typeOf(w.getState(offset(pos, "down"))).id
  return below === BUBBLE_COLUMN || below === MAGMA_BLOCK || below === SOUL_SAND
}

export const bubbleBlocks: BlockTypeDef[] = [
  { id: SOUL_SAND, behavior: bubbleSource },
  { id: MAGMA_BLOCK, behavior: bubbleSource },
  {
    id: BUBBLE_COLUMN,
    behavior: {
      getStateForNeighborUpdate(w, pos, state, direction, neighbor) {
        w.scheduleFluidTick(pos, WATER, 5)
        const above = direction === "up" ? w.states.get(neighbor) : null
        if (
          !canPlaceAt(w, pos) ||
          direction === "down" ||
          (above !== null && above.type.id !== BUBBLE_COLUMN && isStillWater(above))
        ) {
          w.scheduleBlockTick(pos, w.states.typeOf(state), 5)
        }
        return state
      },
      scheduledTick(w, pos, state) {
        update(w, pos, state, w.getState(offset(pos, "down")))
      },
      onEntityCollision(w, pos, state, entity) {
        if (entity.kind === "obstacle") return
        const { material } = w.states.get(w.getState(offset(pos, "up")))
        const surface = (material[MaterialField.flags] & MaterialFlag.air) !== 0
        const drag = w.states.prop(state, "drag") === "true"
        const [x, y, z] = entity.vel
        const vy = drag
          ? Math.max(surface ? -0.9 : -0.3, y - 0.03)
          : Math.min(surface ? 1.8 : 0.7, y + (surface ? 0.1 : 0.06))
        entity.vel = [x, vy, z]
        if (!surface) entity.fallDistance = 0
      },
    },
  },
]

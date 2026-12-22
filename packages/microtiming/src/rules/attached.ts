import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { materialBlocks } from "./materials"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type RuleWorld,
  type StateId,
} from "./registry"
import { scheduleWaterloggedTick } from "./water"

// `LadderBlock/DeadCoralWallFanBlock#canPlaceAt`: the support's facing side is a full square.
function losesFullSquareSupport(w: RuleWorld, pos: Pos, state: StateId, direction: Dir): boolean {
  const facing = OPPOSITE[direction]
  return (
    w.states.prop(state, "facing") === facing &&
    !w.isSideSolidFullSquare(offset(pos, direction), facing)
  )
}

const ladder: BlockBehavior = {
  // `LadderBlock` returns air before scheduling; `DeadCoralWallFanBlock` schedules first.
  getStateForNeighborUpdate(w, pos, state, direction) {
    if (losesFullSquareSupport(w, pos, state, direction)) return AIR
    scheduleWaterloggedTick(w, pos, state)
    return state
  },
}

const deadCoralWallFan: BlockBehavior = {
  getStateForNeighborUpdate(w, pos, state, direction) {
    scheduleWaterloggedTick(w, pos, state)
    return losesFullSquareSupport(w, pos, state, direction) ? AIR : state
  },
}

// `WallBannerBlock/WallSignBlock#canPlaceAt`: the block behind is legacy-solid.
const wall: BlockBehavior = {
  getStateForNeighborUpdate(w, pos, state, direction) {
    if (
      w.states.prop(state, "facing") === OPPOSITE[direction] &&
      !w.isSolid(offset(pos, direction))
    ) {
      return AIR
    }
    scheduleWaterloggedTick(w, pos, state)
    return state
  },
}

// `BannerBlock/SignBlock#canPlaceAt`: the block below is legacy-solid.
const standing: BlockBehavior = {
  getStateForNeighborUpdate(w, pos, state, direction) {
    if (direction === "down" && !w.isSolid(offset(pos, direction))) return AIR
    scheduleWaterloggedTick(w, pos, state)
    return state
  },
}

// `CarpetBlock#canPlaceAt`: anything but air below, checked on every neighbor update.
function canPlaceCarpetAt(w: RuleWorld, pos: Pos): boolean {
  const below = offset(pos, "down")
  return w.getState(below) !== AIR || w.isSolid(below)
}

const carpet: BlockBehavior = {
  canPlaceAt: canPlaceCarpetAt,
  getStateForNeighborUpdate(w, pos, state) {
    return canPlaceCarpetAt(w, pos) ? state : AIR
  },
}

// Vanilla 1.20.1 data/minecraft/tags/blocks/snow_layer_*.json.
const snowLayerCannotSurviveOn: ReadonlySet<string> = new Set([
  "minecraft:ice",
  "minecraft:packed_ice",
  "minecraft:barrier",
])
const snowLayerCanSurviveOn: ReadonlySet<string> = new Set([
  "minecraft:honey_block",
  "minecraft:soul_sand",
  "minecraft:mud",
])

function canPlaceSnowAt(w: RuleWorld, pos: Pos): boolean {
  const below = offset(pos, "down")
  const { type, props } = w.states.get(w.getState(below))
  if (snowLayerCannotSurviveOn.has(type.id)) return false
  return (
    snowLayerCanSurviveOn.has(type.id) ||
    (type.id === "minecraft:snow" && props.layers === "8") ||
    w.isCollisionFaceFullSquare(below, "up")
  )
}

const snow: BlockBehavior = {
  canPlaceAt: canPlaceSnowAt,
  getStateForNeighborUpdate(w, pos, state) {
    return canPlaceSnowAt(w, pos) ? state : AIR
  },
}

export const attachedBlocks: BlockTypeDef[] = []
for (const [id, block] of Object.entries(materialBlocks)) {
  switch (block.overrides.getStateForNeighborUpdate) {
    case "net.minecraft.block.LadderBlock":
      attachedBlocks.push({ id, behavior: ladder })
      break
    case "net.minecraft.block.DeadCoralWallFanBlock":
      attachedBlocks.push({ id, behavior: deadCoralWallFan })
      break
    case "net.minecraft.block.WallBannerBlock":
    case "net.minecraft.block.WallSignBlock":
      attachedBlocks.push({ id, behavior: wall, blockEntity: "inert" })
      break
    case "net.minecraft.block.BannerBlock":
    case "net.minecraft.block.SignBlock":
      attachedBlocks.push({ id, behavior: standing, blockEntity: "inert" })
      break
    case "net.minecraft.block.CarpetBlock":
      attachedBlocks.push({ id, behavior: carpet })
      break
    case "net.minecraft.block.SnowBlock":
      attachedBlocks.push({ id, behavior: snow })
      break
  }
}

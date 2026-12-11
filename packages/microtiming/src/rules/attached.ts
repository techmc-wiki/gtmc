import { offset, OPPOSITE } from "../world/geometry"
import { materialBlocks } from "./materials"
import { AIR, type BlockBehavior, type BlockTypeDef } from "./registry"

// `LadderBlock/DeadCoralWallFanBlock#canPlaceAt`: the support's facing side is a full square.
const fullSquare: BlockBehavior = {
  getStateForNeighborUpdate(w, pos, state, direction) {
    const facing = OPPOSITE[direction]
    return w.states.prop(state, "facing") === facing &&
      !w.isSideSolidFullSquare(offset(pos, direction), facing)
      ? AIR
      : state
  },
}

// `WallBannerBlock/WallSignBlock#canPlaceAt`: the block behind is legacy-solid.
const wall: BlockBehavior = {
  getStateForNeighborUpdate: (w, pos, state, direction) =>
    w.states.prop(state, "facing") === OPPOSITE[direction] && !w.isSolid(offset(pos, direction))
      ? AIR
      : state,
}

// `BannerBlock/SignBlock#canPlaceAt`: the block below is legacy-solid.
const standing: BlockBehavior = {
  getStateForNeighborUpdate: (w, pos, state, direction) =>
    direction === "down" && !w.isSolid(offset(pos, direction)) ? AIR : state,
}

export const attachedBlocks: BlockTypeDef[] = []
for (const [id, block] of Object.entries(materialBlocks)) {
  switch (block.overrides.getStateForNeighborUpdate) {
    case "net.minecraft.block.LadderBlock":
    case "net.minecraft.block.DeadCoralWallFanBlock":
      attachedBlocks.push({ id, behavior: fullSquare })
      break
    case "net.minecraft.block.WallBannerBlock":
    case "net.minecraft.block.WallSignBlock":
      attachedBlocks.push({ id, behavior: wall, blockEntity: "inert" })
      break
    case "net.minecraft.block.BannerBlock":
    case "net.minecraft.block.SignBlock":
      attachedBlocks.push({ id, behavior: standing, blockEntity: "inert" })
      break
  }
}

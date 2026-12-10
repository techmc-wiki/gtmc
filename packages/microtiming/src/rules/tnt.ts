import { primeTnt, spawnTnt } from "../entity/tnt"
import type { Pos } from "../wire"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef, RuleWorld } from "./registry"

function igniteIfPowered(w: RuleWorld, pos: Pos): void {
  if (isReceivingPower(w, pos)) {
    primeTnt(w, pos)
    w.removeBlock(pos, false)
  }
}

export const tnt: BlockTypeDef = {
  id: "minecraft:tnt",
  behavior: {
    onBlockAdded(w, pos, state, old) {
      if (w.states.typeOf(old) !== w.states.typeOf(state)) igniteIfPowered(w, pos)
    },
    neighborUpdate: igniteIfPowered,
    onDestroyedByExplosion(w, pos, random) {
      const entity = spawnTnt(w, pos, random)
      entity.fuse = random.nextInt(20) + 10
    },
  },
}

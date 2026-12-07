import { containers } from "./containers"
import { gates } from "./gates"
import { staticBlockIds } from "./materials"
import { noteBlock } from "./note-block"
import { doors, fenceGates } from "./openable"
import { pistons } from "./piston"
import { poweredRails } from "./rails"
import { redstoneWire } from "./redstone-wire"
import { type BlockTypeDef, Ruleset } from "./registry"
import { shapeBlocks } from "./shapes"
import { redstoneBlock, redstoneLamp } from "./simple"
import { buttons, lever } from "./wall-mounted"

/** Bump whenever any behavior changes, so caches and fingerprints see new rules. */
const RULES_REVISION = 11

const explicitRules: BlockTypeDef[] = [
  ...buttons,
  lever,
  redstoneBlock,
  redstoneLamp,
  noteBlock,
  ...doors,
  ...fenceGates,
  ...gates,
  redstoneWire,
  ...pistons,
  ...shapeBlocks,
  ...poweredRails,
  ...containers,
]
const staticBlocks = staticBlockIds
  .filter((id) => id !== "minecraft:air" && !explicitRules.some((rule) => rule.id === id))
  .map((id) => ({ id }))

export function createRuleset(): Ruleset {
  return new Ruleset([...staticBlocks, ...explicitRules], RULES_REVISION)
}

export { AIR, type BlockType, Ruleset, StateTable, type StateId } from "./registry"

import { composters } from "./composter"
import { containers } from "./containers"
import { entityBlocks } from "./entity-blocks"
import { furnaces } from "./furnace"
import { gates } from "./gates"
import { hoppers } from "./hopper"
import { staticBlockIds } from "./materials"
import { noteBlock } from "./note-block"
import { doors, fenceGates, trapdoors } from "./openable"
import { pistons } from "./piston"
import { rails } from "./rails"
import { redstoneWire } from "./redstone-wire"
import { type BlockTypeDef, Ruleset } from "./registry"
import { saplings } from "./sapling"
import { shapeBlocks } from "./shapes"
import { redstoneBlock, redstoneLamp } from "./simple"
import { tnt } from "./tnt"
import { buttons, lever } from "./wall-mounted"

const explicitRules: BlockTypeDef[] = [
  ...buttons,
  lever,
  redstoneBlock,
  redstoneLamp,
  noteBlock,
  ...doors,
  ...fenceGates,
  ...trapdoors,
  ...gates,
  redstoneWire,
  ...pistons,
  ...shapeBlocks,
  ...rails,
  ...entityBlocks,
  ...containers,
  ...hoppers,
  ...furnaces,
  ...composters,
  ...saplings,
  tnt,
]
const staticBlocks = staticBlockIds
  .filter((id) => id !== "minecraft:air" && !explicitRules.some((rule) => rule.id === id))
  .map((id) => ({ id }))

export function createRuleset(): Ruleset {
  return new Ruleset([...staticBlocks, ...explicitRules])
}

export { AIR, type BlockType, Ruleset, StateTable, type StateId } from "./registry"

import { attachedBlocks } from "./attached"
import { bubbleBlocks } from "./bubble-column"
import { cauldrons } from "./cauldron"
import { composters } from "./composter"
import { containers } from "./containers"
import { entityBlocks } from "./entity-blocks"
import { soulFire } from "./fire"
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
import { scaffolding } from "./scaffolding"
import { shapeBlocks } from "./shapes"
import { enderChest, podzol, redstoneBlock, redstoneLamp, target } from "./simple"
import { tnt } from "./tnt"
import { buttons, lever } from "./wall-mounted"
import { water, waterloggableBlocks } from "./water"

const explicitRules: BlockTypeDef[] = [
  ...attachedBlocks,
  enderChest,
  podzol,
  target,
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
  ...bubbleBlocks,
  ...cauldrons,
  soulFire,
  ...entityBlocks,
  ...containers,
  ...hoppers,
  ...furnaces,
  ...composters,
  ...saplings,
  scaffolding,
  tnt,
  water,
  ...waterloggableBlocks,
]
const staticBlocks = staticBlockIds
  .filter((id) => id !== "minecraft:air" && !explicitRules.some((rule) => rule.id === id))
  .map((id) => ({ id }))

export function createRuleset(): Ruleset {
  return new Ruleset([...staticBlocks, ...explicitRules])
}

export { AIR, type BlockType, Ruleset, StateTable, type StateId } from "./registry"

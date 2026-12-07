import { gates } from "./gates"
import { noteBlock } from "./note-block"
import { doors, fenceGates } from "./openable"
import { pistons } from "./piston"
import { redstoneWire } from "./redstone-wire"
import { type BlockTypeDef, Ruleset } from "./registry"
import { redstoneBlock, redstoneLamp } from "./simple"
import { buttons, lever } from "./wall-mounted"

/** Bump whenever any behavior changes, so caches and fingerprints see new rules. */
const RULES_REVISION = 6

const COLORS = [
  "white",
  "orange",
  "magenta",
  "light_blue",
  "yellow",
  "lime",
  "pink",
  "gray",
  "light_gray",
  "cyan",
  "purple",
  "blue",
  "brown",
  "green",
  "red",
  "black",
]

/** Full cubes without behavior of their own: `[id, instrument, conducts redstone]`. */
const STATIC_CUBES: [string, string, boolean][] = [
  ["stone", "basedrum", true],
  ["cobblestone", "basedrum", true],
  ["smooth_stone", "basedrum", true],
  ["stone_bricks", "basedrum", true],
  ["glass", "hat", false],
  ...COLORS.flatMap((c): [string, string, boolean][] => [
    [`${c}_wool`, "guitar", true],
    [`${c}_concrete`, "basedrum", true],
    [`${c}_stained_glass`, "hat", false],
  ]),
]

const staticCubes = STATIC_CUBES.map(([name, instrument, solidBlock]): BlockTypeDef => ({
  id: `minecraft:${name}`,
  material: { isAir: false, fullSquare: true, solidBlock, instrument },
}))

export function createRuleset(): Ruleset {
  return new Ruleset(
    [
      ...staticCubes,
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
    ],
    RULES_REVISION,
  )
}

export { AIR, type BlockType, Ruleset, StateTable, type StateId } from "./registry"

import { buttons } from "./button"
import { type BlockTypeDef, Ruleset } from "./registry"

/** Bump whenever any behavior changes, so caches and fingerprints see new rules. */
const RULES_REVISION = 1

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

/** Full, conductive cubes without behavior of their own. */
const FULL_CUBES = [
  "stone",
  "cobblestone",
  "smooth_stone",
  "stone_bricks",
  ...COLORS.flatMap((c) => [`${c}_wool`, `${c}_concrete`]),
].map((name): BlockTypeDef => ({
  id: `minecraft:${name}`,
  material: { isAir: false, fullSquare: true, solidBlock: true },
}))

export function createRuleset(): Ruleset {
  return new Ruleset([...FULL_CUBES, ...buttons], RULES_REVISION)
}

export { AIR, type BlockType, Ruleset, StateTable, type StateId } from "./registry"

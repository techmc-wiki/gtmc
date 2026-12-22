import { SimError } from "../errors"
import type { Pos } from "../wire"
import { offset } from "../world/geometry"
import { NO_REDRAW } from "../world/world"
import { blockTags } from "./materials"
import { AIR, type BlockTypeDef, type RuleWorld, type StateId } from "./registry"
import { generateTree } from "./tree"

const SPECIES = ["oak", "birch", "spruce", "jungle", "acacia"] as const
export type TreeSpecies = (typeof SPECIES)[number]

// `nextFloat()` can produce 7,549,748 distinct values strictly below the double literal 0.45.
const BONE_MEAL_SUCCESS = 7549748 / 2 ** 24

// Other vanilla Fertilizable blocks, excluding the members of #saplings handled separately.
const FERTILIZABLE = new Set(
  [
    "bamboo",
    "bamboo_sapling",
    "beetroots",
    "big_dripleaf",
    "big_dripleaf_stem",
    "brown_mushroom",
    "carrots",
    "cave_vines",
    "cave_vines_plant",
    "cocoa",
    "crimson_fungus",
    "crimson_nylium",
    "fern",
    "glow_lichen",
    "grass",
    "grass_block",
    "kelp",
    "kelp_plant",
    "lilac",
    "mangrove_leaves",
    "melon_stem",
    "moss_block",
    "netherrack",
    "peony",
    "pink_petals",
    "pitcher_crop",
    "potatoes",
    "pumpkin_stem",
    "red_mushroom",
    "rooted_dirt",
    "rose_bush",
    "sea_pickle",
    "seagrass",
    "small_dripleaf",
    "sunflower",
    "sweet_berry_bush",
    "torchflower_crop",
    "twisting_vines",
    "twisting_vines_plant",
    "warped_fungus",
    "warped_nylium",
    "weeping_vines",
    "weeping_vines_plant",
    "wheat",
  ].map((id) => `minecraft:${id}`),
)

function grow(w: RuleWorld, pos: Pos, state: StateId, species: TreeSpecies) {
  if (w.states.prop(state, "stage") === "0") {
    w.setBlockState(pos, w.states.with(state, "stage", "1"), NO_REDRAW)
  } else {
    generateTree(w, pos, species)
  }
}

function canPlaceAt(w: RuleWorld, pos: Pos): boolean {
  const soil = w.states.typeOf(w.getState(offset(pos, "down"))).id
  return soil === "minecraft:farmland" || blockTags.dirt.has(soil)
}

export const saplings: BlockTypeDef[] = SPECIES.map((species) => ({
  id: `minecraft:${species}_sapling`,
  behavior: {
    canPlaceAt,
    getStateForNeighborUpdate(w, pos, state) {
      return canPlaceAt(w, pos) ? state : AIR
    },
    randomTickChance: (w) => (w.lightLevel >= 9 ? 1 / 7 : 0),
    randomTick(w, pos, state) {
      grow(w, pos, state, species)
    },
  },
}))

export function boneMeal(w: RuleWorld, target: Pos): boolean {
  const state = w.getState(target)
  const { id } = w.states.typeOf(state)
  for (const species of SPECIES) {
    if (id !== `minecraft:${species}_sapling`) continue
    if (w.pick("boneMeal", target, [1 - BONE_MEAL_SUCCESS, BONE_MEAL_SUCCESS]) === 1) {
      grow(w, target, state, species)
    }
    return true
  }
  if (blockTags.saplings.has(id) || FERTILIZABLE.has(id) || id === "minecraft:water") {
    throw new SimError("E_UNSUPPORTED_MECHANISM", `bone meal on ${id}`, { pos: target })
  }
  return false
}

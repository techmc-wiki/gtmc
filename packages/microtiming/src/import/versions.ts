import { SimError } from "../errors"
import type { Blueprint, PaletteEntry } from "./litematic"
import type { NbtCompound } from "./nbt"

/** The data version the rules model (1.20.1); everything after `decodeLitematic` sees only it. */
export const BASELINE_DATA_VERSION = 3465
/** The oldest data version `UPGRADES` covers (1.16). */
export const OLDEST_DATA_VERSION = 2566
/** The newest data version `DOWNGRADES` covers (1.20.4). */
export const LATEST_DATA_VERSION = 3700

/**
 * One vanilla data change, keyed by `at`, the data version that introduced it (vanilla
 * `DataFixers` schema or the snapshot's data version). Files saved before `at` replay an upgrade;
 * files saved at or after `at` undo a downgrade. When the baseline cannot represent a block
 * state, `blockState` marks the palette entry `unsupported`, so only cells inside the bounds
 * fail. Block properties a save lacks need no step: they take the default state.
 * Only public releases are covered; changes nothing here reads are left alone: item `tag`
 * contents (`GoatHornIdFix` 3094, `StatusEffectDurationFix` 3322, `MobEffectIdFix` 3568) and
 * decorated pot storage (23w41a).
 */
interface Conversion {
  readonly at: number
  readonly blockState?: (entry: PaletteEntry) => PaletteEntry
  readonly itemStack?: (stack: NbtCompound) => void
  readonly entity?: (entity: NbtCompound) => void
}

function renameDirtPath(id: string): string {
  return id === "minecraft:grass_path" ? "minecraft:dirt_path" : id
}

/** Undoes a boolean block property 1.20.1 lacks: `false` is its behaviour, `true` is not. */
function dropFlag(entry: PaletteEntry, key: string, unsupported: string): PaletteEntry {
  const value = entry.properties[key]
  if (value === "true") return { ...entry, unsupported }
  if (value !== "false") return entry
  const { [key]: _, ...properties } = entry.properties
  return { ...entry, properties }
}

/** Oldest first, so each step sees data in the shape the previous version wrote. */
const UPGRADES: readonly Conversion[] = [
  {
    // 20w45a `CauldronRenameFix`: a cauldron holding water became `water_cauldron`.
    at: 2679,
    blockState: (entry) => {
      if (entry.name !== "minecraft:cauldron") return entry
      const level = entry.properties.level
      return level === undefined || level === "0"
        ? { name: entry.name, properties: {} }
        : { ...entry, name: "minecraft:water_cauldron" }
    },
  },
  {
    // 20w45a: `grass_path` renamed `dirt_path` in the block and item registries.
    at: 2680,
    blockState: (entry) => ({ ...entry, name: renameDirtPath(entry.name) }),
    itemStack: (stack) => {
      const id = stack.get("id")
      if (typeof id === "string") stack.set("id", renameDirtPath(id))
    },
  },
]

/** Blocks that gained `powered` in 23w35a; none of them has it in 1.20.1. */
const MOB_HEADS: ReadonlySet<string> = new Set([
  "minecraft:creeper_head",
  "minecraft:creeper_wall_head",
  "minecraft:dragon_head",
  "minecraft:dragon_wall_head",
  "minecraft:piglin_head",
  "minecraft:piglin_wall_head",
  "minecraft:player_head",
  "minecraft:player_wall_head",
  "minecraft:skeleton_skull",
  "minecraft:skeleton_wall_skull",
  "minecraft:wither_skeleton_skull",
  "minecraft:wither_skeleton_wall_skull",
  "minecraft:zombie_head",
  "minecraft:zombie_wall_head",
])

function renameGrass(id: string): string {
  return id === "minecraft:short_grass" ? "minecraft:grass" : id
}

/** Newest first, so each step sees data in the shape its own version wrote. */
const DOWNGRADES: readonly Conversion[] = [
  {
    // 1.20.3-pre1: `grass` renamed `short_grass` in the block and item registries.
    at: 3692,
    blockState: (entry) => ({ ...entry, name: renameGrass(entry.name) }),
    itemStack: (stack) => {
      const id = stack.get("id")
      if (typeof id === "string") stack.set("id", renameGrass(id))
    },
  },
  {
    // 23w42a `PrimedTntBlockStateFixer`: `Fuse` became `fuse`; `block_state` only picks the model.
    at: 3683,
    entity: (entity) => {
      if (entity.get("id") !== "minecraft:tnt") return
      const fuse = entity.get("fuse")
      if (fuse !== undefined) entity.set("Fuse", fuse)
      entity.delete("fuse")
      entity.delete("block_state")
    },
  },
  {
    // 23w35a: heads gained `powered`. A powered head reacts to redstone, which 1.20.1 cannot.
    at: 3571,
    blockState: (entry) =>
      MOB_HEADS.has(entry.name)
        ? dropFlag(entry, "powered", "powered heads are 1.20.2+ behaviour")
        : entry,
  },
  {
    // 23w31a: barriers gained `waterlogged`.
    at: 3567,
    blockState: (entry) =>
      entry.name === "minecraft:barrier"
        ? dropFlag(entry, "waterlogged", "waterlogged barriers are 1.20.2+ behaviour")
        : entry,
  },
]

/**
 * Rewrites a decoded blueprint saved at `dataVersion` into baseline data, in place. Item stacks
 * are the compounds in a tile entity's or entity's `Items` list and an entity's `Item`; malformed
 * NBT is skipped here and reported by the readers that need it.
 */
export function convertToBaseline(blueprint: Blueprint, dataVersion: number): void {
  if (dataVersion < OLDEST_DATA_VERSION || dataVersion > LATEST_DATA_VERSION) {
    throw new SimError(
      "E_IMPORT_FORMAT",
      `MinecraftDataVersion ${dataVersion} is not 1.16–1.20.4`,
      {
        nbtPath: ".MinecraftDataVersion",
      },
    )
  }
  const steps =
    dataVersion < BASELINE_DATA_VERSION
      ? UPGRADES.filter((step) => dataVersion < step.at)
      : DOWNGRADES.filter((step) => dataVersion >= step.at)
  for (const { blockState, itemStack, entity } of steps) {
    for (const region of blueprint.regions) {
      if (blockState) region.palette = region.palette.map((entry) => blockState(entry))
      for (const te of region.tileEntities) if (itemStack) eachStack(te.nbt, itemStack)
      for (const { nbt } of region.entities) {
        entity?.(nbt)
        if (itemStack) eachStack(nbt, itemStack)
      }
    }
  }
}

function eachStack(holder: NbtCompound, visit: (stack: NbtCompound) => void): void {
  const item = holder.get("Item")
  if (item instanceof Map) visit(item)
  const items = holder.get("Items")
  if (!Array.isArray(items)) return
  for (const stack of items) if (stack instanceof Map) visit(stack)
}

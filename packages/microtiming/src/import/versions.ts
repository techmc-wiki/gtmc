import { SimError } from "../errors"
import type { Blueprint, PaletteEntry } from "./litematic"
import { type NbtCompound, nbtNumber } from "./nbt"

/** The data version the rules model (1.20.1); everything after `decodeLitematic` sees only it. */
export const BASELINE_DATA_VERSION = 3465
/** The oldest data version `UPGRADES` covers (1.16). */
export const OLDEST_DATA_VERSION = 2566
/** The newest data version `DOWNGRADES` covers (1.21.11). */
export const LATEST_DATA_VERSION = 4671

/**
 * One vanilla data change, keyed by `at`, the data version that introduced it (vanilla
 * `DataFixers` schema or the snapshot's data version). Files saved before `at` replay an upgrade;
 * files saved at or after `at` undo a downgrade. When the baseline cannot represent the data,
 * `blockState` marks the palette entry `unsupported`, so only cells inside the bounds fail, and
 * the other hooks throw. Block properties a save lacks need no step: they take the default state.
 * Only public releases are covered; changes nothing here reads are left alone, such as item `tag`
 * and `components` contents (`MobEffectIdFix` 3568, `FoodToConsumableFix` 4059), which are only
 * compared within one file, and the furnace's `lit_total_time`, which 1.20.1 derives from the fuel.
 */
interface Conversion {
  readonly at: number
  readonly blockState?: (entry: PaletteEntry) => PaletteEntry
  readonly blockEntity?: (nbt: NbtCompound) => void
  readonly itemStack?: (stack: NbtCompound, nbtPath: string) => void
  readonly entity?: (entity: NbtCompound, nbtPath: string) => void
}

/** Completes an ID as the game does: without a namespace it means `minecraft`. */
function qualified(id: string): string {
  return id.includes(":") ? id : `minecraft:${id}`
}

/** Runs before every step, so the steps and the readers can match whole item IDs. */
const QUALIFY_ITEMS: Omit<Conversion, "at"> = {
  itemStack: (stack) => {
    const id = stack.get("id")
    if (typeof id === "string") stack.set("id", qualified(id))
  },
}

function renameBlockAndItem(from: string, to: string): Omit<Conversion, "at"> {
  return {
    blockState: (entry) => (entry.name === from ? { ...entry, name: to } : entry),
    itemStack: renameItem(from, to),
  }
}

function renameItem(from: string, to: string) {
  return (stack: NbtCompound): void => {
    if (stack.get("id") === from) stack.set("id", to)
  }
}

function renameField(nbt: NbtCompound, from: string, to: string): void {
  const value = nbt.get(from)
  if (value === undefined) return
  nbt.set(to, value)
  nbt.delete(from)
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
    ...renameBlockAndItem("minecraft:grass_path", "minecraft:dirt_path"),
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

/** Newest first, so each step sees data in the shape its own version wrote. */
const DOWNGRADES: readonly Conversion[] = [
  {
    // 1.21.9 `BlockRenameFix`, `ItemRenameFix`: `chain` renamed `iron_chain`.
    at: 4541,
    ...renameBlockAndItem("minecraft:iron_chain", "minecraft:chain"),
  },
  {
    // 1.21.5 `EntityFallDistanceFloatToDoubleFix`. The release also changed the fuse of primed TNT
    // that stores none from 0 to 80.
    at: 4303,
    entity: (entity) => {
      renameField(entity, "fall_distance", "FallDistance")
      if (entity.get("id") === "minecraft:tnt" && nbtNumber(entity.get("fuse")) === undefined) {
        entity.set("fuse", { type: 2, value: 80 })
      }
    },
  },
  {
    // 1.21.4 `BlockEntityFurnaceBurnTimeFix`; only the three furnaces have these fields.
    at: 4181,
    blockEntity: (nbt) => {
      renameField(nbt, "lit_time_remaining", "BurnTime")
      renameField(nbt, "cooking_time_spent", "CookTime")
      renameField(nbt, "cooking_total_time", "CookTimeTotal")
    },
  },
  {
    // 1.21.2 `BoatSplitFix`: one entity type per wood. All keep the size of the 1.20.1 boat.
    at: 4067,
    entity: (entity) => {
      const id = entity.get("id")
      if (typeof id !== "string") return
      if (/^minecraft:\w+_chest_(boat|raft)$/.test(id)) entity.set("id", "minecraft:chest_boat")
      else if (/^minecraft:\w+_(boat|raft)$/.test(id)) entity.set("id", "minecraft:boat")
    },
  },
  {
    // 24w33a: primed TNT gained `explosion_power`; 1.20.1 always explodes with power 4.
    at: 4058,
    entity: (entity, nbtPath) => {
      if (entity.get("id") !== "minecraft:tnt") return
      const power = entity.get("explosion_power")
      if (power !== undefined && nbtNumber(power) !== 4) {
        throw new SimError(
          "E_UNSUPPORTED_MECHANISM",
          "custom TNT explosion power is 1.21.2+ behaviour",
          { nbtPath: `${nbtPath}.explosion_power` },
        )
      }
      entity.delete("explosion_power")
    },
  },
  {
    // 1.20.5 `ItemStackComponentizationFix`: `Count` became `count`, 1 when absent, and `tag`
    // became `components`. Stacks only compare tags, so the components stand in for the tag.
    at: 3818,
    itemStack: (stack, nbtPath) => {
      stack.set("Count", stack.get("count") ?? { type: 3, value: 1 })
      stack.delete("count")
      const components = stack.get("components")
      if (!(components instanceof Map)) return
      const tag: NbtCompound = new Map()
      for (const [key, value] of components) {
        // A leading `!` removes the item's default component.
        const prefix = key.startsWith("!") ? "!" : ""
        const id = qualified(key.slice(prefix.length))
        if (id === "minecraft:max_stack_size") {
          throw new SimError(
            "E_UNSUPPORTED_MECHANISM",
            "custom item stack sizes are 1.20.5+ behaviour",
            { nbtPath: `${nbtPath}.components.${key}` },
          )
        }
        tag.set(prefix + id, value)
      }
      if (tag.size) stack.set("tag", tag)
      stack.delete("components")
    },
  },
  {
    // 1.20.5 `ItemRenameFix`: `scute` renamed `turtle_scute`.
    at: 3800,
    itemStack: renameItem("minecraft:turtle_scute", "minecraft:scute"),
  },
  {
    // 1.20.3-pre1: `grass` renamed `short_grass` in the block and item registries.
    at: 3692,
    ...renameBlockAndItem("minecraft:short_grass", "minecraft:grass"),
  },
  {
    // 23w42a `PrimedTntBlockStateFixer`: `Fuse` became `fuse`; `block_state` only picks the model.
    at: 3683,
    entity: (entity) => {
      if (entity.get("id") !== "minecraft:tnt") return
      renameField(entity, "fuse", "Fuse")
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
      `MinecraftDataVersion ${dataVersion} is not 1.16–1.21.11`,
      {
        nbtPath: ".MinecraftDataVersion",
      },
    )
  }
  const steps =
    dataVersion < BASELINE_DATA_VERSION
      ? UPGRADES.filter((step) => dataVersion < step.at)
      : DOWNGRADES.filter((step) => dataVersion >= step.at)
  for (const { blockState, blockEntity, itemStack, entity } of [QUALIFY_ITEMS, ...steps]) {
    for (const region of blueprint.regions) {
      if (blockState) region.palette = region.palette.map(blockState)
      for (const { nbt, nbtPath } of region.tileEntities) {
        blockEntity?.(nbt)
        if (itemStack) eachStack(nbt, nbtPath, itemStack)
      }
      for (const { nbt, nbtPath } of region.entities) {
        entity?.(nbt, nbtPath)
        if (itemStack) eachStack(nbt, nbtPath, itemStack)
      }
    }
  }
}

function eachStack(
  holder: NbtCompound,
  nbtPath: string,
  visit: (stack: NbtCompound, nbtPath: string) => void,
): void {
  const item = holder.get("Item")
  if (item instanceof Map) visit(item, `${nbtPath}.Item`)
  const items = holder.get("Items")
  if (!Array.isArray(items)) return
  for (const [i, stack] of items.entries()) {
    if (stack instanceof Map) visit(stack, `${nbtPath}.Items[${i}]`)
  }
}

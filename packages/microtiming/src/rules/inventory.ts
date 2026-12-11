import type { EntityState, Vec3 } from "../entity/types"
import { SimError } from "../errors"
import type { Dir, ItemStack, Pos } from "../wire"
import { offset } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { blockTags, compostChance, cookingRecipe, fuelTime, itemMaxCounts } from "./materials"
import { HORIZONTAL } from "./redstone"
import type { Inventory, RuleWorld, StateId } from "./registry"

export interface AutomationInventory {
  readonly pos: Pos
  readonly size: number
  readonly maxCountPerStack: number
  getStack(slot: number): ItemStack | null
  setStack(slot: number, stack: ItemStack | null): void
  removeStack(slot: number, amount: number): ItemStack | null
  /** Direct count change of the existing stack object (Java in-place mutation): no side effects. */
  growStack(slot: number, by: number): void
  markDirty(): void
  isValid(slot: number, stack: ItemStack): boolean
  /** `SidedInventory#getAvailableSlots`; `null` when not sided. */
  sidedSlots(side: Dir): readonly number[] | null
  canInsert(slot: number, stack: ItemStack, side: Dir | null): boolean
  canExtract(slot: number, stack: ItemStack, side: Dir): boolean
  readonly hopperPos: Pos | null
}

const EMPTY_SLOTS = [] as const
const INPUT_SLOT = [0] as const
const FUEL_SLOT = [1] as const
const FURNACE_BOTTOM = [2, 1] as const
const SHULKER_SLOTS = Array.from({ length: 27 }, (_, slot) => slot)
const BUCKET = "minecraft:bucket"
const BONE_MEAL: ItemStack = { id: "minecraft:bone_meal", count: 1, tag: null }

/** `ChestBlock#getFacing`: from this half toward its partner. */
export function chestMateDirection(facing: string, half: string): Dir {
  const index = HORIZONTAL.findIndex((dir) => dir === facing)
  // Chest facings index the four horizontal directions; modulo keeps the rotated index in range.
  return HORIZONTAL[(index + (half === "left" ? 1 : 3)) % 4]!
}

/** `DoubleBlockProperties#toPropertySource`: unmatched halves are single inventories. */
export function chestMate(w: RuleWorld, pos: Pos, state: StateId): Pos | undefined {
  const { type, props } = w.states.get(state)
  if (type.id !== "minecraft:chest" && type.id !== "minecraft:trapped_chest") return
  const half = w.states.prop(state, "type")
  if (half === "single") return
  const mate = offset(pos, chestMateDirection(w.states.prop(state, "facing"), half))
  const other = w.states.get(w.getState(mate))
  if (
    other.type === type &&
    other.props.facing === props.facing &&
    other.props.type === (half === "left" ? "right" : "left") &&
    w.getInventory(mate)
  ) {
    return mate
  }
}

/** `ScreenHandler#calculateComparatorOutput` rounds each float operation. */
export function comparatorFullness(...inventories: readonly Inventory[]): number {
  let fullness = 0
  let size = 0
  for (const inventory of inventories) {
    size += inventory.length
    for (const stack of inventory) {
      if (stack) {
        fullness = Math.fround(
          fullness + Math.fround(stack.count / Math.min(64, itemMaxCounts[stack.id])),
        )
      }
    }
  }
  return fullness === 0 ? 0 : Math.floor(Math.fround(Math.fround(fullness / size) * 14)) + 1
}

function canCombine(left: ItemStack, right: ItemStack): boolean {
  // `NbtFloat/Double#equals`: independently loaded NaN values never compare equal.
  return (
    left.id === right.id && left.tag === right.tag && (left === right || !left.tag?.startsWith("["))
  )
}

function composterInventory(w: RuleWorld, pos: Pos, state: StateId): AutomationInventory {
  const level = Number(w.states.prop(state, "level"))
  const input = level < 7
  const output = level === 8
  let stack = output ? BONE_MEAL : null
  let dirty = false
  return {
    size: level === 7 ? 0 : 1,
    maxCountPerStack: level === 7 ? 64 : 1,
    hopperPos: null,
    pos,
    getStack() {
      return stack
    },
    setStack(_slot, next) {
      stack = next && next.count > 1 ? { ...next, count: 1 } : next
      this.markDirty()
    },
    removeStack(_slot, amount) {
      if (stack === null) return null
      const removed = stack
      stack = amount < stack.count ? { ...stack, count: stack.count - amount } : null
      this.markDirty()
      return amount < removed.count ? { ...removed, count: amount } : removed
    },
    growStack(_slot, by) {
      // Transfer calls this only with an existing stack.
      const existing = stack!
      stack = { ...existing, count: existing.count + by }
    },
    markDirty() {
      if (input && stack) {
        dirty = true
        const chance = compostChance(stack.id)
        if ((level === 0 && chance > 0) || w.pick("composter", pos, [1 - chance, chance]) === 1) {
          const next = level + 1
          w.setBlockState(pos, w.states.with(state, "level", String(next)), NOTIFY_ALL)
          // onBlockAdded already requested this tick; vanilla makes a second, deduplicated request.
          if (next === 7) w.scheduleBlockTick(pos, w.states.typeOf(state), 20)
        }
        stack = null
      } else if (output) {
        w.setBlockState(pos, w.states.with(state, "level", "0"), NOTIFY_ALL)
        dirty = true
      }
    },
    isValid: () => true,
    sidedSlots: (side) =>
      (input && side === "up") || (output && side === "down") ? INPUT_SLOT : EMPTY_SLOTS,
    canInsert: (_slot, item, side) =>
      input && !dirty && side === "up" && compostChance(item.id) >= 0,
    canExtract: (_slot, item, side) =>
      output && !dirty && side === "down" && item.id === BONE_MEAL.id,
  }
}

const INVENTORY_ENTITIES = ["hopper_minecart"] as const

function minecartInventory(
  cart: Extract<EntityState, { kind: "hopper_minecart" }>,
): AutomationInventory {
  const [x, y, z] = cart.pos
  const items = cart.items
  return {
    pos: [Math.floor(x), Math.floor(y), Math.floor(z)],
    size: items.length,
    maxCountPerStack: 64,
    hopperPos: null,
    getStack: (slot) => items[slot] ?? null,
    setStack(slot, stack) {
      items[slot] = stack && stack.count > 64 ? { ...stack, count: 64 } : stack
    },
    removeStack(slot, amount) {
      const stack = items[slot]
      if (!stack) return null
      if (amount >= stack.count) {
        items[slot] = null
        return stack
      }
      items[slot] = { ...stack, count: stack.count - amount }
      return { ...stack, count: amount }
    },
    growStack(slot, by) {
      // Transfer only grows a stack in an occupied slot.
      const stack = items[slot]!
      items[slot] = { ...stack, count: stack.count + by }
    },
    markDirty() {},
    isValid: () => true,
    sidedSlots: () => null,
    canInsert: () => true,
    canExtract: () => true,
  }
}

export function inventoryAt(
  w: RuleWorld,
  location: Pos | Extract<EntityState, { kind: "hopper_minecart" }>,
  point?: Vec3,
): AutomationInventory | null {
  if ("kind" in location) return minecartInventory(location)
  const pos = location
  const state = w.getState(pos)
  const { id, blockEntity } = w.states.typeOf(state)
  if (id === "minecraft:composter") return composterInventory(w, pos, state)
  const inventory = w.getInventory(pos)
  if (!inventory) {
    const [x, y, z] = point ?? [pos[0] + 0.5, pos[1] + 0.5, pos[2] + 0.5]
    const candidates = w.entitiesInBox(
      [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5],
      INVENTORY_ENTITIES,
    )
    if (candidates.length === 0) return null
    const index =
      candidates.length === 1
        ? 0
        : w.pick(
            "entityInventory",
            pos,
            candidates.map(() => 1 / candidates.length),
          )
    const cart = candidates[index]
    if (cart?.kind !== "hopper_minecart") {
      throw new SimError("E_ENGINE_FAULT", "expected hopper minecart inventory")
    }
    return minecartInventory(cart)
  }

  const hopper = id === "minecraft:hopper"
  const furnace = typeof blockEntity === "object" && blockEntity?.ticker === "furnace"
  const shulker = blockTags.shulkerBoxes.has(id)
  const lootable = !hopper && !furnace
  const mate = chestMate(w, pos, state)
  const mateIsRight = mate && w.states.prop(state, "type") === "left"
  const first = mateIsRight ? mate : pos
  const second = mateIsRight ? pos : mate
  const partSize = inventory.length
  const isValid = (slot: number, stack: ItemStack) =>
    !furnace ||
    slot === 0 ||
    (slot === 1 &&
      (fuelTime(stack.id) > 0 || (stack.id === BUCKET && w.getInventory(pos)?.[1]?.id !== BUCKET)))

  return {
    pos,
    size: second ? partSize * 2 : partSize,
    maxCountPerStack: 64,
    hopperPos: hopper ? pos : null,
    getStack(slot) {
      return second && slot >= partSize
        ? (w.getInventory(second)?.[slot - partSize] ?? null)
        : (w.getInventory(first)?.[slot] ?? null)
    },
    setStack(slot, stack) {
      const previous = this.getStack(slot)
      const next =
        stack && stack.count > this.maxCountPerStack
          ? { ...stack, count: this.maxCountPerStack }
          : stack
      const right = !second || slot < partSize
      const part = right ? first : second
      if (next !== previous) w.writeInventorySlot(part, right ? slot : slot - partSize, next)
      if (lootable) {
        w.markDirty(part)
      } else if (furnace && slot === 0 && (!stack || !previous || !canCombine(previous, stack))) {
        const cookingType =
          id === "minecraft:smoker"
            ? "smoking"
            : id === "minecraft:blast_furnace"
              ? "blasting"
              : "smelting"
        const recipe = stack && cookingRecipe(cookingType, stack.id)
        w.setFurnaceTimer(pos, {
          ...w.getFurnaceTimer(pos),
          cookTime: 0,
          cookTimeTotal: recipe?.cookTime ?? 200,
        })
        w.markDirty(pos)
      }
    },
    removeStack(slot, amount) {
      const stack = this.getStack(slot)
      if (stack === null) return null
      const removed = Math.min(amount, stack.count)
      const right = !second || slot < partSize
      const part = right ? first : second
      w.writeInventorySlot(
        part,
        right ? slot : slot - partSize,
        removed === stack.count ? null : { ...stack, count: stack.count - removed },
      )
      if (lootable) w.markDirty(part)
      return removed === stack.count ? stack : { ...stack, count: removed }
    },
    growStack(slot, by) {
      // Transfer calls this only with an existing stack.
      const stack = this.getStack(slot)!
      const right = !second || slot < partSize
      w.writeInventorySlot(right ? first : second, right ? slot : slot - partSize, {
        ...stack,
        count: stack.count + by,
      })
    },
    markDirty() {
      w.markDirty(first)
      if (second) w.markDirty(second)
    },
    isValid,
    sidedSlots: (side) =>
      furnace
        ? side === "up"
          ? INPUT_SLOT
          : side === "down"
            ? FURNACE_BOTTOM
            : FUEL_SLOT
        : shulker
          ? SHULKER_SLOTS
          : null,
    canInsert: (slot, stack) =>
      shulker ? !blockTags.shulkerBoxes.has(stack.id) : isValid(slot, stack),
    canExtract: (slot, stack, side) =>
      !furnace ||
      side !== "down" ||
      slot !== 1 ||
      stack.id === BUCKET ||
      stack.id === "minecraft:water_bucket",
  }
}

/** `HopperBlockEntity#transfer`: a null remainder means every item moved. */
export function transfer(
  w: RuleWorld,
  sourceHopper: Pos | null,
  to: AutomationInventory,
  stack: ItemStack,
  side: Dir | null,
): ItemStack | null {
  const slots = side === null ? null : to.sidedSlots(side)
  const receiver = to.hopperPos
  let count = stack.count
  for (let i = 0; i < (slots?.length ?? to.size); i++) {
    const slot = slots?.[i] ?? i
    const existing = to.getStack(slot)
    const remainder = count === stack.count ? stack : { id: stack.id, count, tag: stack.tag }
    if (!to.isValid(slot, remainder) || !to.canInsert(slot, remainder, side)) continue
    if (existing) {
      if (!canCombine(existing, remainder)) continue
      const moved = Math.min(remainder.count, itemMaxCounts[existing.id] - existing.count)
      if (moved <= 0) continue
      to.growStack(slot, moved)
      to.markDirty()
      count -= moved
      if (count === 0) return null
      continue
    }

    // Only a formerly empty receiver gets a new cooldown; setters can mutate the inventory.
    const emptyHopper =
      receiver !== null && w.getInventory(receiver)?.every((item) => item === null)
    to.setStack(slot, remainder)
    if (emptyHopper && receiver) {
      const timer = w.getHopperTimer(receiver)
      if (timer.cooldown <= 8) {
        const k =
          sourceHopper &&
          (timer.lastTickTime ?? -Infinity) >=
            (w.getHopperTimer(sourceHopper).lastTickTime ?? -Infinity)
            ? 1
            : 0
        w.setHopperTimer(receiver, { ...timer, cooldown: 8 - k })
      }
    }
    to.markDirty()
    return null
  }
  return count === stack.count ? stack : { id: stack.id, count, tag: stack.tag }
}

import { SimError } from "../errors"
import type { Dir, ItemStack, Pos } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { NO_REDRAW } from "../world/world"
import {
  blockTags,
  itemMaxCounts,
  MaterialField,
  MaterialFlag,
  specialDispenseItems,
} from "./materials"
import { HORIZONTAL, isReceivingPower } from "./redstone"
import type { BlockBehavior, BlockTypeDef, Inventory, RuleWorld, StateId } from "./registry"

const CHEST = "minecraft:chest"
const TRAPPED_CHEST = "minecraft:trapped_chest"
const HOPPER = "minecraft:hopper"
const DROPPER = "minecraft:dropper"
const DISPENSER = "minecraft:dispenser"
const BARREL = "minecraft:barrel"

/** `ChestBlock#getFacing`: from this half toward its partner. */
function chestMateDirection(facing: string, half: string): Dir {
  return HORIZONTAL[(HORIZONTAL.indexOf(facing as Dir) + (half === "left" ? 1 : 3)) % 4]!
}

function chestBlocked(w: RuleWorld, pos: Pos): boolean {
  return Boolean(
    w.states.get(w.getState(offset(pos, "up"))).material[MaterialField.flags] &
    MaterialFlag.solidBlock,
  )
}

/** `DoubleBlockProperties#toPropertySource`: unmatched halves are single inventories. */
function chestMate(w: RuleWorld, pos: Pos, state: StateId): Pos | undefined {
  const { type, props } = w.states.get(state)
  if ((type.id !== CHEST && type.id !== TRAPPED_CHEST) || props.type === "single") return
  const mate = offset(pos, chestMateDirection(props.facing!, props.type!))
  const other = w.states.get(w.getState(mate))
  if (
    other.type === type &&
    other.props.facing === props.facing &&
    other.props.type === (props.type === "left" ? "right" : "left")
  ) {
    return mate
  }
}

/** `ScreenHandler#calculateComparatorOutput`: Java rounds each float operation. */
function comparatorOutput(w: RuleWorld, pos: Pos, state: StateId): number {
  const { type, props } = w.states.get(state)
  if ((type.id === CHEST || type.id === TRAPPED_CHEST) && chestBlocked(w, pos)) return 0
  const mate = chestMate(w, pos, state)
  if (mate && chestBlocked(w, mate)) return 0
  const inventory = w.getInventory(pos)!
  const other = mate && w.getInventory(mate)!
  let size = inventory.length
  let fullness: number
  if (other) {
    size += other.length
    // The right half always comes first, including for binary32 accumulation.
    fullness =
      props.type === "left"
        ? accumulateFullness(inventory, accumulateFullness(other, 0))
        : accumulateFullness(other, accumulateFullness(inventory, 0))
  } else {
    fullness = accumulateFullness(inventory, 0)
  }
  return fullness === 0 ? 0 : Math.floor(Math.fround(Math.fround(fullness / size) * 14)) + 1
}

function accumulateFullness(inventory: Inventory, fullness: number): number {
  for (const stack of inventory) {
    if (stack !== null) {
      fullness = Math.fround(
        fullness + Math.fround(stack.count / Math.min(64, itemMaxCounts[stack.id]!)),
      )
    }
  }
  return fullness
}

/** An enabled hopper must not be able to enter either supported-inventory transfer path. */
export function checkHopperTransfer(w: RuleWorld, pos: Pos, state: StateId) {
  const { enabled, facing } = w.states.get(state).props
  if (enabled !== "true") return
  if (
    w.getInventory(offset(pos, "up")) ||
    (w.getInventory(offset(pos, facing as Dir)) &&
      w.getInventory(pos)!.some((stack) => stack !== null))
  ) {
    throw new SimError("E_UNSUPPORTED_MECHANISM", "hopper transfer is v2", { pos })
  }
}

/** `BlockEntity#markDirty` updates comparators even if the inventory did not change. */
function markDirty(w: RuleWorld, pos: Pos) {
  w.updateComparators(pos, w.states.typeOf(w.getState(pos)))
}

/** `HopperBlockEntity#transfer`: each supported inventory exposes all its slots on the inserting face. */
function insertOne(w: RuleWorld, pos: Pos, state: StateId, item: ItemStack): boolean {
  const target = w.states.typeOf(state).id
  if (blockTags.shulkerBoxes.has(target) && blockTags.shulkerBoxes.has(item.id)) return false
  const mate = chestMate(w, pos, state)
  const rightIsMate = mate && w.states.prop(state, "type") === "left"
  const first = rightIsMate ? mate : pos
  const second = rightIsMate ? pos : mate
  // `NbtFloat/Double#equals`: independently loaded NaN values never compare equal.
  const canMergeTag = !item.tag?.startsWith("[")
  const maxCount = itemMaxCounts[item.id]!
  for (let part: Pos | undefined = first; part; part = part === first ? second : undefined) {
    const inventory = w.getInventory(part)!
    for (let slot = 0; slot < inventory.length; slot++) {
      const stack = inventory[slot]!
      if (
        stack !== null &&
        (stack.id !== item.id || stack.count >= maxCount || !canMergeTag || stack.tag !== item.tag)
      ) {
        continue
      }
      w.writeInventorySlot(part, slot, {
        id: item.id,
        count: (stack?.count ?? 0) + 1,
        tag: item.tag,
      })
      if (target === HOPPER) checkHopperTransfer(w, pos, state)
      // LootableContainerBlockEntity#setStack marks the specific half dirty on an empty-slot set.
      // Hopper's setter does not; a merge never calls a setter.
      if (stack === null && target !== HOPPER) markDirty(w, part)
      markDirty(w, first)
      if (second) markDirty(w, second)
      return true
    }
  }
  return false
}

const containerBehavior: BlockBehavior = {
  comparatorOutput,
  onStateReplaced(w, pos, state, newState) {
    const type = w.states.typeOf(state)
    if (type !== w.states.typeOf(newState)) w.updateComparators(pos, type)
  },
}

const barrelBehavior: BlockBehavior = {
  ...containerBehavior,
  checkCold(w, _pos, state) {
    return w.states.prop(state, "open") === "true"
      ? "open barrel has no recorded viewer recheck"
      : null
  },
}

const chestBehavior: BlockBehavior = {
  ...containerBehavior,
  getStateForNeighborUpdate(w, _pos, state, direction, neighbor) {
    const { type, props } = w.states.get(state)
    const other = w.states.get(neighbor)
    if (other.type === type && direction !== "up" && direction !== "down") {
      if (
        props.type === "single" &&
        other.props.type !== "single" &&
        props.facing === other.props.facing &&
        chestMateDirection(other.props.facing!, other.props.type!) === OPPOSITE[direction]
      ) {
        return w.states.with(state, "type", other.props.type === "left" ? "right" : "left")
      }
    } else if (chestMateDirection(props.facing!, props.type!) === direction) {
      return w.states.with(state, "type", "single")
    }
    return state
  },
}

const ejectorBehavior: BlockBehavior = {
  ...containerBehavior,
  neighborUpdate(w, pos, state) {
    const powered = isReceivingPower(w, pos) || isReceivingPower(w, offset(pos, "up"))
    if (powered === (w.states.prop(state, "triggered") === "true")) return
    if (powered) w.scheduleBlockTick(pos, w.states.typeOf(state), 4)
    w.setBlockState(pos, w.states.with(state, "triggered", String(powered)), NO_REDRAW)
  },
  scheduledTick(w, pos, state) {
    const slot = w.chooseDispenseSlot(pos)
    if (slot < 0) return
    const stack = w.getInventory(pos)![slot]!
    let consume = true
    if (w.states.typeOf(state).id === DROPPER) {
      const target = offset(pos, w.states.prop(state, "facing") as Dir)
      if (w.getInventory(target)) consume = insertOne(w, target, w.getState(target), stack)
    } else if (specialDispenseItems.has(stack.id)) {
      throw new SimError("E_UNSUPPORTED_MECHANISM", `dispenser behavior for ${stack.id} is v2`, {
        pos,
        item: stack.id,
      })
    }
    // The setter caps even a failed insertion's unchanged copy and always marks it dirty.
    const count = Math.min(64, stack.count - Number(consume))
    if (count !== stack.count) {
      w.writeInventorySlot(pos, slot, count === 0 ? null : { ...stack, count })
    }
    markDirty(w, pos)
  },
}

const hopperBehavior: BlockBehavior = {
  ...containerBehavior,
  neighborUpdate(w, pos, state) {
    const enabled = !isReceivingPower(w, pos)
    if (enabled === (w.states.prop(state, "enabled") === "true")) return
    const next = w.states.with(state, "enabled", String(enabled))
    w.setBlockState(pos, next, NO_REDRAW)
    checkHopperTransfer(w, pos, next)
  },
}

export const containers: BlockTypeDef[] = [
  { id: CHEST, behavior: chestBehavior, blockEntity: { inventorySize: 27 } },
  { id: TRAPPED_CHEST, behavior: chestBehavior, blockEntity: { inventorySize: 27 } },
  { id: BARREL, behavior: barrelBehavior, blockEntity: { inventorySize: 27 } },
  { id: HOPPER, behavior: hopperBehavior, blockEntity: { inventorySize: 5 } },
  { id: DROPPER, behavior: ejectorBehavior, blockEntity: { inventorySize: 9 } },
  { id: DISPENSER, behavior: ejectorBehavior, blockEntity: { inventorySize: 9 } },
  ...[...blockTags.shulkerBoxes].map((id) => ({
    id,
    behavior: containerBehavior,
    blockEntity: { inventorySize: 27 },
  })),
]

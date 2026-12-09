import { scatter } from "../entity/drop"
import { boxOf } from "../entity/move"
import type { Box, EntityState, Vec3 } from "../entity/types"
import type { Dir, ItemStack, Pos } from "../wire"
import { offset, OPPOSITE, PP_ORDER } from "../world/geometry"
import { NO_REDRAW, NOTIFY_LISTENERS } from "../world/world"
import { type AutomationInventory, comparatorFullness, inventoryAt, transfer } from "./inventory"
import { itemMaxCounts } from "./materials"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef, RuleWorld, StateId } from "./registry"

type Item = Extract<EntityState, { kind: "item" }>
type HopperCart = Extract<EntityState, { kind: "hopper_minecart" }>
const ITEMS = ["item"] as const
// BitSetVoxelSet coalesces Z, then X, then Y; the inner column extends into the top cuboid.
const INPUT: readonly Box[] = [
  [0.125, 0.6875, 0.125, 0.875, 2, 0.875],
  [0, 1, 0, 0.125, 2, 1],
  [0.125, 1, 0, 1, 2, 0.125],
  [0.125, 1, 0.875, 1, 2, 1],
  [0.875, 1, 0.125, 1, 2, 0.875],
]

// Carpet uses the vanilla wool block IDs, not carpet or a material property.
function woolColor(w: RuleWorld, pos: Pos): string | undefined {
  return /^minecraft:([a-z_]+)_wool$/.exec(w.states.typeOf(w.getState(pos)).id)?.[1]
}

function push(
  w: RuleWorld,
  pos: Pos,
  target: Pos,
  side: Dir,
  hopper: AutomationInventory,
): boolean {
  const color = w.carpet.hopperCounters && woolColor(w, target)
  if (color) {
    for (let slot = 0; slot < hopper.size; slot++) {
      const stack = hopper.getStack(slot)
      if (stack) {
        w.addToCounter(color, stack)
        hopper.setStack(slot, null)
      }
    }
    return true
  }

  const destination = inventoryAt(w, target)
  if (!destination) return false
  w.beginTransfer("push", pos, destination.pos)
  const slots = destination.sidedSlots(side)
  const capacity = slots?.length ?? destination.size
  let full = true
  for (let i = 0; i < capacity; i++) {
    const stack = destination.getStack(slots?.[i] ?? i)
    if (!stack || stack.count < itemMaxCounts[stack.id]) {
      full = false
      break
    }
  }
  let moved: ItemStack | null = null
  if (!full) {
    for (let slot = 0; slot < hopper.size; slot++) {
      const original = hopper.getStack(slot)
      if (!original) continue
      // This slot is known nonempty and only this call removes it before transfer.
      const item = hopper.removeStack(slot, 1)!
      if (transfer(w, hopper.hopperPos, destination, item, side) === null) {
        destination.markDirty()
        if (w.carpet.hopperNoItemCost && woolColor(w, offset(pos, "up"))) {
          hopper.setStack(slot, original)
        }
        moved = item
        break
      }
      hopper.setStack(slot, original)
    }
  }
  w.endTransfer(moved)
  return moved !== null
}

function pull(w: RuleWorld, source: AutomationInventory, hopper: AutomationInventory): boolean {
  w.beginTransfer("pull", source.pos, hopper.pos)
  const slots = source.sidedSlots("down")
  let moved: ItemStack | null = null
  for (let i = 0; i < (slots?.length ?? source.size); i++) {
    const slot = slots?.[i] ?? i
    const original = source.getStack(slot)
    if (!original || !source.canExtract(slot, original, "down")) continue
    // The available slot is nonempty; its extraction callback runs before the transfer.
    const item = source.removeStack(slot, 1)!
    if (transfer(w, source.hopperPos, hopper, item, null) === null) {
      source.markDirty()
      moved = item
      break
    }
    source.setStack(slot, original)
  }
  w.endTransfer(moved)
  return moved !== null
}

function extractItem(w: RuleWorld, hopper: AutomationInventory, item: Item): boolean {
  const stack = item.stack
  const [x, y, z] = item.pos
  w.beginTransfer("pull", [Math.floor(x), Math.floor(y), Math.floor(z)], hopper.pos)
  const remainder = transfer(w, null, hopper, stack, null)
  if (remainder === null) {
    // A collision may discard an item from inside its own move/tick.
    item.stack = { ...stack, count: 0 }
    w.removeEntity(item)
  } else {
    item.stack = remainder
  }
  w.endTransfer(
    remainder === stack
      ? null
      : remainder === null
        ? stack
        : { ...stack, count: stack.count - remainder.count },
  )
  return remainder === null
}

function extract(w: RuleWorld, hopper: AutomationInventory, [x, y, z]: Vec3): boolean {
  const above = y + 1
  const source = inventoryAt(w, [Math.floor(x), Math.floor(above), Math.floor(z)], [x, above, z])
  if (source) return pull(w, source, hopper)
  const ox = x - 0.5
  const oy = y - 0.5
  const oz = z - 0.5
  for (const [a, b, c, d, e, f] of INPUT) {
    for (const item of w.entitiesInBox([ox + a, oy + b, oz + c, ox + d, oy + e, oz + f], ITEMS)) {
      if (item.kind === "item" && extractItem(w, hopper, item)) return true
    }
  }
  return false
}

export function collectHopperMinecart(w: RuleWorld, cart: HopperCart): void {
  // Looking up a specific cart always returns its inventory, with no random selection.
  const inventory = inventoryAt(w, cart)!
  const [x, y, z] = cart.pos
  if (extract(w, inventory, [x, y + 0.5, z])) return
  const [a, b, c, d, e, f] = boxOf(cart)
  for (const item of w.entitiesInBox([a - 0.25, b, c - 0.25, d + 0.25, e, f + 0.25], ITEMS)) {
    if (item.kind === "item" && extractItem(w, inventory, item)) return
  }
}

function insertAndExtract(w: RuleWorld, pos: Pos, state: StateId, item?: Item): void {
  const timer = w.getHopperTimer(pos)
  if (timer.cooldown > 0 || w.states.prop(state, "enabled") !== "true") return
  // A live hopper always has an inventory and its state's facing is a direction.
  const hopper = inventoryAt(w, pos)!
  const direction = w.states.prop(state, "facing")
  const facing = PP_ORDER.find((dir) => dir === direction)!
  const target = offset(pos, facing)
  const side = OPPOSITE[facing]
  const [x, y, z] = pos
  const point: Vec3 = [x + 0.5, y + 0.5, z + 0.5]
  const exchange = () => {
    // Re-read the inventory after pushing, before testing fullness.
    const pushed =
      w.getInventory(pos)!.some((stack) => stack !== null) && push(w, pos, target, side, hopper)
    const full = w
      .getInventory(pos)!
      .every((stack) => stack && stack.count === itemMaxCounts[stack.id])
    const pulled =
      !full &&
      (item ? item.stack.count !== 0 && extractItem(w, hopper, item) : extract(w, hopper, point))
    return pushed || pulled
  }
  if (!exchange()) return
  w.setHopperTimer(pos, { ...timer, cooldown: 8 })
  if (w.carpet.hopperCounters && w.carpet.hopperCountersUnlimitedSpeed && woolColor(w, target)) {
    for (let i = 0; i < 32_767; i++) if (!exchange()) break
    w.setHopperTimer(pos, { ...timer, cooldown: 0 })
  }
  w.markDirty(pos)
}

function updateEnabled(w: RuleWorld, pos: Pos, state: StateId, flags: number) {
  const enabled = String(!isReceivingPower(w, pos))
  if (w.states.prop(state, "enabled") !== enabled) {
    w.setBlockState(pos, w.states.with(state, "enabled", enabled), flags)
  }
}

export const hoppers: BlockTypeDef[] = [
  {
    id: "minecraft:hopper",
    blockEntity: { inventorySize: 5, ticker: "hopper" },
    behavior: {
      comparatorOutput(w, pos) {
        const inventory = w.getInventory(pos)
        return inventory ? comparatorFullness(inventory) : 0
      },
      onStateReplaced(w, pos, state, newState) {
        const type = w.states.typeOf(state)
        if (type === w.states.typeOf(newState)) return
        const items = w.getInventory(pos)
        if (!items) return
        if (items.some((stack) => stack !== null)) scatter(w, pos, items, w.sample("drop", pos))
        w.updateComparators(pos, type)
      },
      onBlockAdded(w, pos, state, oldState) {
        if (w.states.typeOf(state) !== w.states.typeOf(oldState)) {
          updateEnabled(w, pos, state, NOTIFY_LISTENERS)
        }
      },
      neighborUpdate(w, pos, state) {
        updateEnabled(w, pos, state, NO_REDRAW)
      },
      tick(w, pos, state) {
        const cooldown = Math.max(0, w.getHopperTimer(pos).cooldown - 1)
        w.setHopperTimer(pos, { cooldown, lastTickTime: w.getTime() })
        insertAndExtract(w, pos, state)
      },
      onEntityCollision(w, pos, state, entity) {
        if (entity.kind !== "item" || entity.stack.count === 0) return
        const [x, y, z, maxX, maxY, maxZ] = boxOf(entity)
        const [ox, oy, oz] = pos
        if (
          INPUT.some(
            ([a, b, c, d, e, f]) =>
              x < ox + d &&
              maxX > ox + a &&
              y < oy + e &&
              maxY > oy + b &&
              z < oz + f &&
              maxZ > oz + c,
          )
        ) {
          insertAndExtract(w, pos, state, entity)
        }
      },
    },
  },
]

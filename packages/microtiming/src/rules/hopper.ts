import type { Dir, ItemStack, Pos } from "../wire"
import { offset, OPPOSITE, PP_ORDER } from "../world/geometry"
import { NO_REDRAW, NOTIFY_LISTENERS } from "../world/world"
import { type AutomationInventory, comparatorFullness, inventoryAt, transfer } from "./inventory"
import { itemMaxCounts } from "./materials"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef, RuleWorld, StateId } from "./registry"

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
  w.beginTransfer("push", pos, target)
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
      if (transfer(w, pos, destination, item, side) === null) {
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

function pull(w: RuleWorld, pos: Pos, hopper: AutomationInventory): boolean {
  const above = offset(pos, "up")
  const source = inventoryAt(w, above)
  if (!source) return false
  w.beginTransfer("pull", above, pos)
  const slots = source.sidedSlots("down")
  let moved: ItemStack | null = null
  for (let i = 0; i < (slots?.length ?? source.size); i++) {
    const slot = slots?.[i] ?? i
    const original = source.getStack(slot)
    if (!original || !source.canExtract(slot, original, "down")) continue
    // The available slot is nonempty; its extraction callback runs before the transfer.
    const item = source.removeStack(slot, 1)!
    if (transfer(w, above, hopper, item, null) === null) {
      source.markDirty()
      moved = item
      break
    }
    source.setStack(slot, original)
  }
  w.endTransfer(moved)
  return moved !== null
}

function insertAndExtract(
  w: RuleWorld,
  pos: Pos,
  target: Pos,
  side: Dir,
  hopper: AutomationInventory,
): boolean {
  // The ticker's hopper always has an inventory. Re-read it after pushing, before testing fullness.
  const pushed =
    w.getInventory(pos)!.some((stack) => stack !== null) && push(w, pos, target, side, hopper)
  const full = w
    .getInventory(pos)!
    .every((stack) => stack && stack.count === itemMaxCounts[stack.id])
  const pulled = !full && pull(w, pos, hopper)
  return pushed || pulled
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
        if (type !== w.states.typeOf(newState) && w.getInventory(pos)) {
          w.updateComparators(pos, type)
        }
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
        const lastTickTime = w.getTime()
        const cooldown = Math.max(0, w.getHopperTimer(pos).cooldown - 1)
        w.setHopperTimer(pos, { cooldown, lastTickTime })
        if (cooldown > 0 || w.states.prop(state, "enabled") !== "true") return
        // A live hopper ticker always has its inventory and its state's facing is a direction.
        const hopper = inventoryAt(w, pos)!
        const direction = w.states.prop(state, "facing")
        const facing = PP_ORDER.find((dir) => dir === direction)!
        const side = OPPOSITE[facing]
        const target = offset(pos, facing)
        if (!insertAndExtract(w, pos, target, side, hopper)) return
        w.setHopperTimer(pos, { cooldown: 8, lastTickTime })
        if (
          w.carpet.hopperCounters &&
          w.carpet.hopperCountersUnlimitedSpeed &&
          woolColor(w, target)
        ) {
          for (let i = 0; i < 32_767; i++) {
            if (!insertAndExtract(w, pos, target, side, hopper)) break
          }
          w.setHopperTimer(pos, { cooldown: 0, lastTickTime })
        }
        w.markDirty(pos)
      },
    },
  },
]

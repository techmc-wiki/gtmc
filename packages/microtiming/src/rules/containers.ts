import { scatter } from "../entity/drop"
import { spawnTnt } from "../entity/tnt"
import { SimError } from "../errors"
import type { Dir, ItemStack, Pos } from "../wire"
import { offset, OFFSET, OPPOSITE, PP_ORDER } from "../world/geometry"
import { NO_REDRAW } from "../world/world"
import {
  chestMate,
  chestMateDirection,
  comparatorFullness,
  inventoryAt,
  transfer,
} from "./inventory"
import { blockTags, MaterialField, MaterialFlag, specialDispenseItems } from "./materials"
import { isReceivingPower } from "./redstone"
import type { BlockBehavior, BlockTypeDef, RuleWorld, StateId } from "./registry"
import { boneMeal } from "./sapling"
import { scheduleWaterloggedTick } from "./water"

const CHEST = "minecraft:chest"
const TRAPPED_CHEST = "minecraft:trapped_chest"
const DROPPER = "minecraft:dropper"
const DISPENSER = "minecraft:dispenser"
const BARREL = "minecraft:barrel"

function chestBlocked(w: RuleWorld, pos: Pos): boolean {
  return Boolean(
    w.states.get(w.getState(offset(pos, "up"))).material[MaterialField.flags] &
    MaterialFlag.solidBlock,
  )
}

function comparatorOutput(w: RuleWorld, pos: Pos, state: StateId): number {
  const local = w.getInventory(pos)
  if (!local) return 0
  const { type, props } = w.states.get(state)
  if (type.id !== CHEST && type.id !== TRAPPED_CHEST) return comparatorFullness(local)
  if (chestBlocked(w, pos)) return 0
  const mate = chestMate(w, pos, state)
  if (!mate) return comparatorFullness(local)
  if (chestBlocked(w, mate)) return 0
  // chestMate only returns a partner with an inventory; RIGHT precedes LEFT in the float sum.
  const other = w.getInventory(mate)!
  return props.type === "left" ? comparatorFullness(other, local) : comparatorFullness(local, other)
}

const containerBehavior: BlockBehavior = {
  comparatorOutput,
  onStateReplaced(w, pos, state, newState) {
    const type = w.states.typeOf(state)
    if (type === w.states.typeOf(newState)) return
    const items = w.getInventory(pos)
    if (!items) return
    if (!blockTags.shulkerBoxes.has(type.id) && items.some((stack) => stack !== null)) {
      scatter(w, pos, items, w.sample("drop", pos))
    }
    w.updateComparators(pos, type)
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
  getStateForNeighborUpdate(w, pos, state, direction, neighbor) {
    scheduleWaterloggedTick(w, pos, state)
    const { type, props } = w.states.get(state)
    const other = w.states.get(neighbor)
    if (other.type === type && direction !== "up" && direction !== "down") {
      if (
        props.type === "single" &&
        other.props.type !== "single" &&
        props.facing === other.props.facing &&
        chestMateDirection(w.states.prop(neighbor, "facing"), w.states.prop(neighbor, "type")) ===
          OPPOSITE[direction]
      ) {
        return w.states.with(state, "type", other.props.type === "left" ? "right" : "left")
      }
    } else if (
      chestMateDirection(w.states.prop(state, "facing"), w.states.prop(state, "type")) === direction
    ) {
      return w.states.with(state, "type", "single")
    }
    return state
  },
}

function spawnItem(w: RuleWorld, pos: Pos, facing: Dir, stack: ItemStack): void {
  const [x, y, z] = pos
  const random = w.sample("dispenseItem", pos)
  // The initial ItemEntity constructor draws X and Z velocity before dispense overwrites them.
  random.nextDouble()
  random.nextDouble()
  const speed = random.nextDouble() * 0.1 + 0.2
  const triangular = (mode: number) =>
    mode + 0.0172275 * 6 * (random.nextDouble() - random.nextDouble())
  const [dx, dy, dz] = OFFSET[facing]
  w.spawnEntity({
    kind: "item",
    pos: [x + 0.5 + 0.7 * dx, y + 0.5 + 0.7 * dy - (dy ? 0.125 : 0.15625), z + 0.5 + 0.7 * dz],
    vel: [triangular(dx * speed), triangular(0.2), triangular(dz * speed)],
    stack,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
    ageMod40: 0,
    health: 5,
    pickupDelay: 0,
    infiniteAge: false,
  })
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
    // The scheduled ejector holds a nine-slot block entity.
    const own = w.getInventory(pos)!
    const occupied: { slot: number; stack: ItemStack }[] = []
    for (const [slot, stack] of own.entries()) {
      if (stack) occupied.push({ slot, stack })
    }
    if (occupied.length === 0) {
      w.logDispense(pos, -1)
      return
    }
    const choice = w.pick(
      "dispenseSlot",
      pos,
      occupied.map(() => 1 / occupied.length),
    )
    // pick returns an ordinal in the supplied weights, not a physical slot number.
    const { slot, stack } = occupied[choice]!
    w.logDispense(pos, slot)
    // An ejector's facing is one of the six directions.
    const direction = w.states.prop(state, "facing")
    const facing = PP_ORDER.find((dir) => dir === direction)!
    const target = offset(pos, facing)
    // The block entity used for slot selection also provides the write-back view.
    const self = inventoryAt(w, pos)!
    const rest = stack.count === 1 ? null : { ...stack, count: stack.count - 1 }
    const item = rest === null ? stack : { ...stack, count: 1 }
    if (w.states.typeOf(state).id === DROPPER) {
      const destination = inventoryAt(w, target)
      if (destination) {
        w.beginTransfer("insert", pos, destination.pos)
        const moved = transfer(w, null, destination, item, OPPOSITE[facing]) === null
        self.setStack(slot, moved ? rest : stack)
        w.endTransfer(moved ? item : null)
      } else {
        spawnItem(w, pos, facing, item)
        if (!w.carpet.dropperNoItemCost) self.setStack(slot, rest)
      }
    } else {
      const consume = stack.id === "minecraft:bone_meal" ? boneMeal(w, target) : true
      if (stack.id === "minecraft:tnt") {
        spawnTnt(w, target, w.sample("tntPrime", target))
      } else if (stack.id !== "minecraft:bone_meal") {
        if (specialDispenseItems.has(stack.id)) {
          throw new SimError(
            "E_UNSUPPORTED_MECHANISM",
            `unsupported dispenser behavior for ${stack.id}`,
            {
              pos,
              item: stack.id,
            },
          )
        }
        spawnItem(w, pos, facing, item)
      }
      if (!w.carpet.dispenserNoItemCost) self.setStack(slot, consume ? rest : stack)
    }
  },
}

export const containers: BlockTypeDef[] = [
  { id: CHEST, behavior: chestBehavior, blockEntity: { inventorySize: 27 } },
  { id: TRAPPED_CHEST, behavior: chestBehavior, blockEntity: { inventorySize: 27 } },
  { id: BARREL, behavior: barrelBehavior, blockEntity: { inventorySize: 27 } },
  { id: DROPPER, behavior: ejectorBehavior, blockEntity: { inventorySize: 9 } },
  { id: DISPENSER, behavior: ejectorBehavior, blockEntity: { inventorySize: 9 } },
  ...[...blockTags.shulkerBoxes].map((id) => ({
    id,
    behavior: containerBehavior,
    blockEntity: { inventorySize: 27 },
  })),
]

import { scatter } from "../entity/drop"
import type { Pos } from "../wire"
import { NOTIFY_ALL } from "../world/world"
import { comparatorFullness } from "./inventory"
import { type CookingType, cookingRecipe, fuelTime, itemMaxCounts } from "./materials"
import type { BlockTypeDef, RuleWorld, StateId } from "./registry"

const furnaceTypes = {
  "minecraft:furnace": "smelting",
  "minecraft:smoker": "smoking",
  "minecraft:blast_furnace": "blasting",
} satisfies Record<string, CookingType>

function tick(w: RuleWorld, pos: Pos, state: StateId, type: CookingType) {
  // A live furnace ticker always has its initial three slots.
  const [input, fuel, output] = w.getInventory(pos)!
  let { burnTime, fuelTime: totalFuel, cookTime, cookTimeTotal } = w.getFurnaceTimer(pos)
  const wasBurning = burnTime > 0
  let dirty = false
  if (wasBurning) burnTime--

  if (burnTime > 0 || (fuel && input)) {
    const recipe = input && cookingRecipe(type, input.id)
    const canCook =
      recipe &&
      (!output || (output.id === recipe.result && output.count < itemMaxCounts[recipe.result]))
    if (burnTime <= 0 && canCook && fuel) {
      const duration = fuelTime(fuel.id)
      totalFuel = burnTime = type === "smelting" ? duration : Math.trunc(duration / 2)
      if (burnTime > 0) {
        dirty = true
        w.writeInventorySlot(
          pos,
          1,
          fuel.count > 1
            ? { ...fuel, count: fuel.count - 1 }
            : fuel.id === "minecraft:lava_bucket"
              ? { id: "minecraft:bucket", count: 1, tag: null }
              : null,
        )
      }
    }

    if (burnTime > 0 && canCook && input && recipe) {
      cookTime++
      if (cookTime === cookTimeTotal) {
        cookTime = 0
        // Only input selects the recipe, and it hasn't changed since the lookup above.
        cookTimeTotal = recipe.cookTime
        w.writeInventorySlot(
          pos,
          2,
          output
            ? { ...output, count: output.count + 1 }
            : { id: recipe.result, count: 1, tag: null },
        )
        if (
          input.id === "minecraft:wet_sponge" &&
          w.getInventory(pos)?.[1]?.id === "minecraft:bucket"
        ) {
          w.writeInventorySlot(pos, 1, { id: "minecraft:water_bucket", count: 1, tag: null })
        }
        w.writeInventorySlot(
          pos,
          0,
          input.count === 1 ? null : { ...input, count: input.count - 1 },
        )
        dirty = true
      }
    } else {
      cookTime = 0
    }
  } else if (cookTime > 0) {
    cookTime = Math.min(Math.max(cookTime - 2, 0), cookTimeTotal)
  }

  w.setFurnaceTimer(pos, { burnTime, fuelTime: totalFuel, cookTime, cookTimeTotal })
  const burning = burnTime > 0
  if (wasBurning !== burning) {
    dirty = true
    w.setBlockState(pos, w.states.with(state, "lit", String(burning)), NOTIFY_ALL)
  }
  if (dirty) w.markDirty(pos)
}

export const furnaces: BlockTypeDef[] = Object.entries(furnaceTypes).map(([id, type]) => ({
  id,
  blockEntity: { inventorySize: 3, ticker: "furnace" },
  behavior: {
    comparatorOutput(w, pos) {
      const inventory = w.getInventory(pos)
      return inventory ? comparatorFullness(inventory) : 0
    },
    onStateReplaced(w, pos, state, newState) {
      const block = w.states.typeOf(state)
      if (block === w.states.typeOf(newState)) return
      const items = w.getInventory(pos)
      if (!items) return
      if (items.some((stack) => stack !== null)) scatter(w, pos, items, w.sample("drop", pos))
      w.updateComparators(pos, block)
    },
    tick(w, pos, state) {
      tick(w, pos, state, type)
    },
  },
}))

import { readFileSync } from "node:fs"

import { SimError } from "../errors"
import { canonicalItemTag, type NbtValue } from "../import/nbt"
import type { ItemStack, Pos } from "../wire"
import { itemMaxCounts } from "./materials"
import type { RuleWorld, StateId } from "./registry"

/**
 * The node subset of the vanilla 1.20.1 block loot tables (`data/minecraft/loot_tables/blocks`),
 * as written by the material dump. The dump rejects any other node type, so this union is closed.
 */
export type NumberProvider =
  | number
  | { type: "minecraft:uniform"; min: number; max: number }
  | { type: "minecraft:binomial"; n: number; p: number }

export type LootCondition =
  | { condition: "minecraft:any_of"; terms: LootCondition[] }
  | { condition: "minecraft:inverted"; term: LootCondition }
  | {
      condition: "minecraft:block_state_property"
      block: string
      properties: Record<string, string>
    }
  /** Every table uses the empty predicate on `this`: true when the context has an entity. */
  | { condition: "minecraft:entity_properties"; entity: "this"; predicate: Record<string, never> }
  | {
      condition: "minecraft:location_check"
      offsetY: number
      predicate: { block: { blocks: string[]; state: Record<string, string> } }
    }
  /** Always false: block drops here never have a tool. */
  | { condition: "minecraft:match_tool"; predicate: unknown }
  | { condition: "minecraft:random_chance"; chance: number }
  | { condition: "minecraft:survives_explosion" }
  | {
      condition: "minecraft:table_bonus"
      enchantment: string
      /** Index 0 is the chance for an empty tool. */
      chances: [number, ...number[]]
    }

type Conditional = { conditions?: LootCondition[] }

export type LootFunction = Conditional &
  (
    | {
        function: "minecraft:apply_bonus"
        enchantment: string
        formula: "minecraft:ore_drops"
      }
    | {
        function: "minecraft:apply_bonus"
        enchantment: string
        formula: "minecraft:uniform_bonus_count"
        parameters: { bonusMultiplier: number }
      }
    | {
        function: "minecraft:apply_bonus"
        enchantment: string
        formula: "minecraft:binomial_with_bonus_count"
        parameters: { extra: number; probability: number }
      }
    | { function: "minecraft:copy_name"; source: string }
    | { function: "minecraft:copy_nbt"; source: string; ops: unknown[] }
    | { function: "minecraft:copy_state"; block: string; properties: string[] }
    | { function: "minecraft:explosion_decay" }
    | { function: "minecraft:limit_count"; limit: { min?: number; max?: number } }
    | { function: "minecraft:set_contents"; type: string; entries: LootEntry[] }
    | { function: "minecraft:set_count"; count: NumberProvider; add: boolean }
  )

export type LootEntry = Conditional &
  (
    | { type: "minecraft:item"; name: string; functions?: LootFunction[] }
    | { type: "minecraft:alternatives"; children: LootEntry[] }
    | { type: "minecraft:dynamic"; name: string }
  )

export type LootPool = Conditional & {
  rolls: number
  bonus_rolls: number
  entries: LootEntry[]
  functions?: LootFunction[]
}

export type LootTable = { pools?: LootPool[]; functions?: LootFunction[] }

// Trusted same-build data, validated by the material dump.
export const lootTables: Readonly<Record<string, LootTable>> = JSON.parse(
  readFileSync(new URL("./data/loot-1.20.1.json", import.meta.url), "utf8"),
) as Record<string, LootTable>

/** Item tag of a shulker box dropped empty. */
export const EMPTY_SHULKER_TAG = canonicalItemTag(
  new Map<string, NbtValue>([
    [
      "BlockEntityTag",
      new Map<string, NbtValue>([
        ["Items", []],
        ["id", "minecraft:shulker_box"],
      ]),
    ],
  ]),
)

function floatChance(p: number): number {
  return Math.ceil(Math.fround(p) * 2 ** 24) / 2 ** 24
}

function matches(
  actual: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
) {
  return Object.entries(expected).every(([key, value]) => actual[key] === value)
}

/**
 * `AbstractBlock#getDroppedStacks` for `state` at `pos` with an empty tool and no explosion
 * radius; `thisEntity` is true when the context carries a source entity (explosions).
 * Discrete draws go through `w.pick("loot", pos, weights)`.
 */
export function blockLoot(
  w: RuleWorld,
  pos: Pos,
  state: StateId,
  thisEntity: boolean,
): ItemStack[] {
  let evaluated = w.states.get(state)
  if (evaluated.type.id === "minecraft:moving_piston") {
    const motion = w.getPiston(pos)
    if (!motion) return []
    evaluated = w.states.get(motion.pushed)
  }
  const { type, props } = evaluated
  const tableId = type.materials.lootTable
  if (tableId === null) return []
  const table = lootTables[tableId]
  const result: ItemStack[] = []

  function unsupported(node: string): never {
    throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported block loot: ${node}`, {
      pos,
      block: type.id,
    })
  }

  function chance(p: number) {
    const q = floatChance(p)
    return w.pick("loot", pos, [1 - q, q]) === 1
  }

  function passes(condition: LootCondition): boolean {
    switch (condition.condition) {
      case "minecraft:any_of":
        return condition.terms.some(passes)
      case "minecraft:inverted":
        return !passes(condition.term)
      case "minecraft:block_state_property":
        return matches(props, condition.properties)
      case "minecraft:entity_properties":
        return thisEntity
      case "minecraft:location_check": {
        const { block } = condition.predicate
        const [x, y, z] = pos
        const neighbor = w.states.get(w.getState([x, y + condition.offsetY, z]))
        return block.blocks.includes(neighbor.type.id) && matches(neighbor.props, block.state)
      }
      case "minecraft:match_tool":
        return false
      case "minecraft:random_chance":
        return chance(condition.chance)
      case "minecraft:survives_explosion":
        return true
      case "minecraft:table_bonus":
        return chance(condition.chances[0])
      default:
        return condition satisfies never
    }
  }

  function binomial(n: number, p: number) {
    const q = floatChance(p)
    let choose = 1
    return w.pick(
      "loot",
      pos,
      Array.from({ length: n + 1 }, (_, k) => {
        const weight = choose * q ** k * (1 - q) ** (n - k)
        choose = (choose * (n - k)) / (k + 1)
        return weight
      }),
    )
  }

  function countOf(provider: NumberProvider): number {
    if (typeof provider === "number") return Math.round(Math.fround(provider))
    switch (provider.type) {
      case "minecraft:uniform": {
        const min = Math.round(Math.fround(provider.min))
        const max = Math.round(Math.fround(provider.max))
        const size = max - min + 1
        return size <= 1
          ? min
          : min +
              w.pick(
                "loot",
                pos,
                Array.from({ length: size }, () => 1 / size),
              )
      }
      case "minecraft:binomial":
        return binomial(provider.n, provider.p)
      default:
        return provider satisfies never
    }
  }

  function expand(entry: LootEntry): Extract<LootEntry, { type: "minecraft:item" }> | undefined {
    if (entry.conditions?.every(passes) === false) return
    switch (entry.type) {
      case "minecraft:item":
        return entry
      case "minecraft:alternatives":
        for (const child of entry.children) {
          const choice = expand(child)
          if (choice) return choice
        }
        return
      case "minecraft:dynamic":
        return unsupported(entry.name)
      default:
        return entry satisfies never
    }
  }

  for (const pool of table?.pools ?? []) {
    if (pool.conditions?.every(passes) === false) continue
    for (const entry of pool.entries) {
      const choice = expand(entry)
      if (!choice) continue
      const id = choice.name
      const max = itemMaxCounts[id]
      if (max === undefined) throw new SimError("E_ENGINE_FAULT", `unknown loot item ${id}`)
      let count = 1
      let tag: string | null = null
      for (const functions of [choice.functions, pool.functions, table?.functions]) {
        for (const fn of functions ?? []) {
          if (fn.conditions?.every(passes) === false) continue
          switch (fn.function) {
            case "minecraft:apply_bonus":
              switch (fn.formula) {
                case "minecraft:binomial_with_bonus_count":
                  count += binomial(fn.parameters.extra, fn.parameters.probability)
                  break
                case "minecraft:ore_drops":
                case "minecraft:uniform_bonus_count":
                  break
                default:
                  fn satisfies never
              }
              break
            case "minecraft:set_count":
              count = Math.max(0, Math.min(max, (fn.add ? count : 0) + countOf(fn.count)))
              break
            case "minecraft:limit_count":
              if (fn.limit.min !== undefined) count = Math.max(count, fn.limit.min)
              if (fn.limit.max !== undefined) count = Math.min(count, fn.limit.max)
              break
            case "minecraft:set_contents":
              if (count <= 0) break
              if (w.getInventory(pos)?.some((stack) => stack !== null && stack.count > 0)) {
                unsupported("non-empty shulker box")
              }
              tag = EMPTY_SHULKER_TAG
              break
            case "minecraft:copy_state":
              unsupported(fn.function)
              break
            case "minecraft:copy_name":
            case "minecraft:copy_nbt":
            case "minecraft:explosion_decay":
              break
            default:
              fn satisfies never
          }
        }
      }
      while (count > max) {
        result.push({ id, count: max, tag })
        count -= max
      }
      result.push({ id, count, tag })
    }
  }
  return result
}

import { blockLoot } from "../rules/loot"
import type { JavaRandom, RuleWorld, StateId } from "../rules/registry"
import type { ItemStack, Pos } from "../wire"
import type { EntityState, Vec3 } from "./types"

function spawn(w: RuleWorld, pos: Vec3, stack: ItemStack, vel: Vec3, pickupDelay: number): void {
  w.spawnEntity({
    kind: "item",
    pos,
    vel,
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
    pickupDelay,
    infiniteAge: false,
  })
}

function dropVelocity(random: JavaRandom): Vec3 {
  return [random.nextDouble() * 0.2 - 0.1, 0.2, random.nextDouble() * 0.2 - 0.1]
}

export function dropStacks(w: RuleWorld, pos: Pos, state: StateId): void {
  if (!w.gamerules.doTileDrops) return
  const stacks = blockLoot(w, pos, state, false)
  if (stacks.length === 0) return
  const random = w.sample("drop", pos)
  for (const stack of stacks) dropStack(w, pos, stack, random)
}

export function dropStack(
  w: RuleWorld,
  [x, y, z]: Pos,
  stack: ItemStack,
  random: JavaRandom,
): void {
  const at: Vec3 = [
    x + 0.5 + (random.nextDouble() * 0.5 - 0.25),
    y + 0.5 + (random.nextDouble() * 0.5 - 0.25) - 0.125,
    z + 0.5 + (random.nextDouble() * 0.5 - 0.25),
  ]
  if (stack.count > 0) spawn(w, at, stack, dropVelocity(random), 10)
}

export function scatter(
  w: RuleWorld,
  [x, y, z]: Vec3,
  stacks: readonly (ItemStack | null)[],
  random: JavaRandom,
): void {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const fz = Math.floor(z)
  const triangular = (mode: number) =>
    mode + 0.11485000171139836 * (random.nextDouble() - random.nextDouble())
  for (const stack of stacks) {
    const at: Vec3 = [
      fx + random.nextDouble() * 0.75 + 0.125,
      fy + random.nextDouble() * 0.75,
      fz + random.nextDouble() * 0.75 + 0.125,
    ]
    if (stack === null) continue
    for (let remaining = stack.count; remaining > 0;) {
      const count = Math.min(random.nextInt(21) + 10, remaining)
      remaining -= count
      // The item constructor draws default X and Z velocity before the scatterer overrides it.
      random.nextDouble()
      random.nextDouble()
      spawn(w, at, { ...stack, count }, [triangular(0), triangular(0.2), triangular(0)], 0)
    }
  }
}

export function dropEntityStack(
  w: RuleWorld,
  entity: Exclude<EntityState, { kind: "obstacle" }>,
  stack: ItemStack,
  random: JavaRandom,
): void {
  if (stack.count > 0) spawn(w, entity.pos, stack, dropVelocity(random), 10)
}

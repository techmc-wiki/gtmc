import type { JavaRandom } from "../rules/registry"
import type { Pos } from "../wire"
import type { World } from "../world/world"

export function sampleRandomTicks(world: World, random: JavaRandom, speed: number): Pos[] {
  const picked: Pos[] = []
  if (speed === 0) return picked

  const { min, max } = world.ctx.bounds
  const minX = Math.floor(min[0] / 16)
  const minY = Math.floor(min[1] / 16)
  const minZ = Math.floor(min[2] / 16)
  const maxY = Math.floor(max[1] / 16)
  const width = Math.floor(max[0] / 16) - minX + 1
  const depth = Math.floor(max[2] / 16) - minZ + 1
  const chunks = Array.from({ length: width * depth }, (_, i) => i)
  for (let i = chunks.length - 1; i > 0; i--) {
    const j = random.nextInt(i + 1)
    const chunk = chunks[i]!
    chunks[i] = chunks[j]!
    chunks[j] = chunk
  }

  const probe: Pos = [0, 0, 0]
  for (const chunk of chunks) {
    const x = (minX + (chunk % width)) * 16
    const z = (minZ + Math.floor(chunk / width)) * 16
    const fromX = Math.max(min[0], x)
    const toX = Math.min(max[0], x + 15)
    const fromZ = Math.max(min[2], z)
    const toZ = Math.min(max[2], z + 15)
    for (let sectionY = minY; sectionY <= maxY; sectionY++) {
      const y = sectionY * 16
      const toY = Math.min(max[1], y + 15)
      // No index is maintained: scan the clipped section until the first random-tickable type.
      let hasRandomTicks = false
      section: for (probe[1] = Math.max(min[1], y); probe[1] <= toY; probe[1]++) {
        for (probe[2] = fromZ; probe[2] <= toZ; probe[2]++) {
          for (probe[0] = fromX; probe[0] <= toX; probe[0]++) {
            if (world.states.typeOf(world.getState(probe)).behavior.randomTickChance) {
              hasRandomTicks = true
              break section
            }
          }
        }
      }
      if (!hasRandomTicks) continue

      for (let i = 0; i < speed; i++) {
        const bits = random.nextInt(4096)
        const pos: Pos = [x + (bits & 15), y + ((bits >> 4) & 15), z + (bits >> 8)]
        if (world.cellOf(pos) < 0) continue
        const state = world.getState(pos)
        const chance = world.states.typeOf(state).behavior.randomTickChance?.(world, pos, state)
        if (chance !== undefined && chance > 0 && random.nextFloat() < chance) picked.push(pos)
      }
    }
  }
  return picked
}

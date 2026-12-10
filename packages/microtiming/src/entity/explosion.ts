import { SimError } from "../errors"
import { blockLoot, EMPTY_SHULKER_TAG } from "../rules/loot"
import { blockTags, itemMaxCounts, MaterialField, MaterialFlag } from "../rules/materials"
import { AIR, type JavaRandom, type RuleWorld } from "../rules/registry"
import type { ItemStack, Pos } from "../wire"
import { NOTIFY_ALL } from "../world/world"
import { dropEntityStack, dropStack, scatter } from "./drop"
import { boxOf } from "./move"
import { type Box, ENTITY_KINDS, ENTITY_SIZE, type EntityState, type Vec3 } from "./types"

const f = Math.fround
const POWER = 4
const REACH = POWER * 2
const STEP = f(0.3)
const LOSS = f(0.22500001)
const EPS = 1e-7
const AXES = [0, 1, 2] as const

// The 16 direction components are shared across all boundary rays.
const RAY_AXIS = Array.from({ length: 16 }, (_, i) => f(f(f(i / 15) * 2) - 1))

type Drop = { pos: Pos; stack: ItemStack }

function collect(w: RuleWorld, origin: Vec3, random: JavaRandom): Pos[] {
  const positions = new Map<string, Pos>()
  const pos: Pos = [0, 0, 0]
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      for (let k = 0; k < 16; k++) {
        if (i > 0 && i < 15 && j > 0 && j < 15 && k > 0 && k < 15) continue
        const dx = RAY_AXIS[i]
        const dy = RAY_AXIS[j]
        const dz = RAY_AXIS[k]
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
        const sx = (dx / length) * STEP
        const sy = (dy / length) * STEP
        const sz = (dz / length) * STEP
        let [x, y, z] = origin
        for (
          let h = f(POWER * f(f(0.7) + f(random.nextFloat() * f(0.6))));
          h > 0;
          h = f(h - LOSS)
        ) {
          pos[0] = Math.floor(x)
          pos[1] = Math.floor(y)
          pos[2] = Math.floor(z)
          const { type, material } = w.states.get(w.getState(pos))
          const water = w.fluidAt(pos)
          if (water || !(material[MaterialField.flags] & MaterialFlag.air)) {
            const resistance = Math.max(f(type.materials.blastResistance), water ? 100 : 0)
            h = f(h - f(f(resistance + STEP) * STEP))
          }
          if (h > 0) {
            const key = pos.join()
            if (!positions.has(key)) positions.set(key, [...pos])
          }
          x += sx
          y += sy
          z += sz
        }
      }
    }
  }
  return [...positions.values()]
}

/** VoxelShape first checks just inside the ray, then Box tests entry faces with a tolerance. */
function hits(box: Box, start: Vec3, delta: Vec3, inside: Vec3): boolean {
  if (
    inside[0] >= box[0] &&
    inside[0] < box[3] &&
    inside[1] >= box[1] &&
    inside[1] < box[4] &&
    inside[2] >= box[2] &&
    inside[2] < box[5]
  ) {
    return true
  }

  for (const a of AXES) {
    const d = delta[a]
    if (Math.abs(d) <= EPS) continue
    const t = (box[d > 0 ? a : a + 3] - start[a]) / d
    if (t <= 0 || t >= 1) continue
    const b = (a + 1) % 3
    const c = (a + 2) % 3
    const u = start[b] + t * delta[b]
    const v = start[c] + t * delta[c]
    if (box[b] - EPS < u && u < box[b + 3] + EPS && box[c] - EPS < v && v < box[c + 3] + EPS) {
      return true
    }
  }
  return false
}

function blocked(w: RuleWorld, start: Vec3, end: Vec3): boolean {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const dz = end[2] - start[2]
  if (dx * dx + dy * dy + dz * dz < EPS) return false

  const delta: Vec3 = [dx, dy, dz]
  const inside: Vec3 = [start[0] + dx * 0.001, start[1] + dy * 0.001, start[2] + dz * 0.001]
  const pos: Pos = [0, 0, 0]
  const direction: Pos = [0, 0, 0]
  const stride: Pos = [0, 0, 0]
  const next: Pos = [0, 0, 0]
  // BlockView walks slightly past both endpoints; the shape tests use the unextended ray.
  for (const axis of AXES) {
    const from = start[axis] - EPS * delta[axis]
    const distance = end[axis] + EPS * delta[axis] - from
    const cell = Math.floor(from)
    const step = Math.sign(distance)
    pos[axis] = cell
    direction[axis] = step
    stride[axis] = step === 0 ? Number.MAX_VALUE : step / distance
    const fraction = from - cell
    next[axis] = stride[axis] * (step > 0 ? 1 - fraction : fraction)
  }
  for (;;) {
    for (const box of w.collisionBoxes(pos)) if (hits(box, start, delta, inside)) return true
    // Equal crossing times prefer Z, then Y, then X.
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
    if (next[axis] > 1) return false
    pos[axis] += direction[axis]
    next[axis] += stride[axis]
  }
}

function exposure(w: RuleWorld, origin: Vec3, [x, y, z, maxX, maxY, maxZ]: Box): number {
  const width = maxX - x
  const height = maxY - y
  const depth = maxZ - z
  const dx = 1 / (2 * width + 1)
  const dy = 1 / (2 * height + 1)
  const dz = 1 / (2 * depth + 1)
  const ox = (1 - Math.floor(1 / dx) * dx) / 2
  const oz = (1 - Math.floor(1 / dz) * dz) / 2
  let clear = 0
  let total = 0
  for (let a = 0; a <= 1; a += dx) {
    for (let b = 0; b <= 1; b += dy) {
      for (let c = 0; c <= 1; c += dz) {
        if (!blocked(w, [x + a * width + ox, y + b * height, z + c * depth + oz], origin)) clear++
        total++
      }
    }
  }
  return f(clear / total)
}

function affectEntities(w: RuleWorld, origin: Vec3, stream: () => JavaRandom): void {
  const [x, y, z] = origin
  const entities = w.entitiesInBox(
    [
      Math.floor(x - REACH - 1),
      Math.floor(y - REACH - 1),
      Math.floor(z - REACH - 1),
      Math.floor(x + REACH + 1),
      Math.floor(y + REACH + 1),
      Math.floor(z + REACH + 1),
    ],
    ENTITY_KINDS,
  )
  const obstacle = entities.find((entity) => entity.kind === "obstacle")
  if (obstacle) {
    throw new SimError("E_UNSUPPORTED_MECHANISM", "explosion reaching an unsupported entity", {
      entity: obstacle.id,
      origin,
    })
  }

  for (const entity of entities) {
    if (entity.kind === "obstacle") continue
    const [ex, ey, ez] = entity.pos
    const dx = ex - x
    const dy = ey - y
    const dz = ez - z
    const ratio = Math.sqrt(dx * dx + dy * dy + dz * dz) / REACH
    if (ratio > 1) continue
    const ky = entity.kind === "tnt" ? dy : ey + f(f(ENTITY_SIZE[entity.kind][1]) * f(0.85)) - y
    const length = Math.sqrt(dx * dx + ky * ky + dz * dz)
    if (length === 0) continue
    const impact = (1 - ratio) * exposure(w, origin, boxOf(entity))
    const damage = Math.trunc(((impact * impact + impact) / 2) * 7 * REACH + 1)

    switch (entity.kind) {
      case "item": {
        const { id, tag } = entity.stack
        if (id === "minecraft:nether_star") break
        entity.health = Math.trunc(f(f(entity.health) - damage))
        if (entity.health <= 0) {
          if (
            tag !== null &&
            ((blockTags.shulkerBoxes.has(id) && tag !== EMPTY_SHULKER_TAG) ||
              id === "minecraft:bundle")
          ) {
            throw new SimError(
              "E_UNSUPPORTED_MECHANISM",
              "explosion destroying an item with contents",
              {
                item: id,
                pos: entity.pos,
              },
            )
          }
          w.removeEntity(entity)
        }
        break
      }
      case "minecart":
      case "hopper_minecart":
        entity.wobble = f(entity.wobble + f(10 * damage))
        if (entity.wobble > 40) {
          // `dropItems`: `kill()` (storage carts scatter first), then the cart item, then `onBroken`.
          const random = stream()
          if (entity.kind === "hopper_minecart") {
            scatter(w, entity.pos, entity.items, random)
            entity.items.fill(null)
          }
          w.removeEntity(entity)
          dropEntityStack(
            w,
            entity,
            { id: `minecraft:${entity.kind}`, count: 1, tag: null },
            random,
          )
          if (entity.kind === "hopper_minecart") scatter(w, entity.pos, entity.items, random)
        }
        break
      case "tnt":
        break
      default:
        entity satisfies never
    }
    const [vx, vy, vz] = entity.vel
    entity.vel = [
      vx + (dx / length) * impact,
      vy + (ky / length) * impact,
      vz + (dz / length) * impact,
    ]
  }
}

function merge(drops: Drop[], pos: Pos, stack: ItemStack): void {
  const { id, tag } = stack
  const max = itemMaxCounts[id]
  let remaining = stack.count
  for (const prior of drops) {
    const other = prior.stack
    if (other.id !== id || other.tag !== tag || remaining + other.count > max) continue
    const count = Math.min(Math.min(max, 16) - other.count, remaining)
    if (count !== 0) prior.stack = { ...other, count: other.count + count }
    remaining -= count
    if (remaining <= 0) return
  }
  drops.push({ pos, stack: remaining === stack.count ? stack : { ...stack, count: remaining } })
}

function affectBlocks(w: RuleWorld, positions: Pos[], random: JavaRandom): void {
  for (let j = positions.length; j > 1; j--) {
    const i = random.nextInt(j)
    const last = positions[j - 1]
    positions[j - 1] = positions[i]
    positions[i] = last
  }
  const drops: Drop[] = []
  for (const pos of positions) {
    const state = w.getState(pos)
    const { type, material } = w.states.get(state)
    if (material[MaterialField.flags] & MaterialFlag.air) continue
    if (w.gamerules.doTileDrops && type.id !== "minecraft:tnt") {
      for (const stack of blockLoot(w, pos, state, true)) merge(drops, pos, stack)
    }
    w.setBlockState(pos, AIR, NOTIFY_ALL)
    type.behavior.onDestroyedByExplosion?.(w, pos, random)
  }
  for (const { pos, stack } of drops) dropStack(w, pos, stack, random)
}

/** The caller has already removed the TNT. */
export function explode(w: RuleWorld, source: Extract<EntityState, { kind: "tnt" }>): void {
  const [x, y, z] = source.pos
  const origin: Vec3 = [x, y + f(ENTITY_SIZE.tnt[1]) * 0.0625, z]
  w.beginExplosion(origin, POWER)
  let random: JavaRandom | undefined
  const stream = () =>
    (random ??= w.sample("explosion", [Math.floor(x), Math.floor(origin[1]), Math.floor(z)]))
  const positions = w.carpet.explosionNoBlockDamage ? null : collect(w, origin, stream())
  affectEntities(w, origin, stream)
  if (positions !== null) affectBlocks(w, positions, stream())
  w.endExplosion()
}

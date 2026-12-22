import { blockTags, itemMaxCounts, MaterialField } from "../rules/materials"
import type { RuleWorld } from "../rules/registry"
import type { Dir, Pos } from "../wire"
import { offset, OFFSET } from "../world/geometry"
import { damageEntity, isFireImmune } from "./damage"
import { fluidHeight, updateWaterState } from "./fluid"
import { boxOf, isSpaceEmpty, move } from "./move"
import { ENTITY_SIZE, type EntityState } from "./types"

type Item = Extract<EntityState, { kind: "item" }>

const f = Math.fround
const EPS = 1e-7
const WATER_THRESHOLD = f(f(f(ENTITY_SIZE.item[1]) * f(0.85)) - f(0.11111111))
const ESCAPE = ["north", "south", "west", "east", "up"] as const
const ITEMS = ["item"] as const
const DESPAWN_AGE = 6000
const noclipItems = new WeakSet<EntityState>()

export function isNoClip(entity: EntityState): boolean {
  return noclipItems.has(entity)
}

function pushOutOfBlocks(w: RuleWorld, item: Item, x: number, y: number, z: number): void {
  const pos: Pos = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const [dx, dy, dz] = [x - pos[0], y - pos[1], z - pos[2]]
  let direction: Dir = "up"
  let nearest = Infinity
  for (const side of ESCAPE) {
    const distance =
      side === "north"
        ? dz
        : side === "south"
          ? 1 - dz
          : side === "west"
            ? dx
            : side === "east"
              ? 1 - dx
              : 1 - dy
    if (distance >= nearest) continue
    const neighbor = offset(pos, side)
    const boxes = w.states.get(w.getState(neighbor)).material[MaterialField.collision]
    // The dump preserves disjoint cells of each voxel grid. Full-cube collision fills unit volume and nothing outside it.
    let volume = 0
    for (const [a, b, c, d, e, g] of boxes) {
      if (a < 0 || b < 0 || c < 0 || d > 1 || e > 1 || g > 1) {
        volume = 0
        break
      }
      volume += (d - a) * (e - b) * (g - c)
    }
    if (volume === 1) continue
    nearest = distance
    direction = side
  }
  const speed = f(f(w.sample("pushOut", pos).nextFloat() * f(0.2)) + f(0.1))
  const [u, v, t] = OFFSET[direction]
  const [vx, vy, vz] = item.vel
  item.vel = [u ? u * speed : vx * 0.75, v ? v * speed : vy * 0.75, t ? t * speed : vz * 0.75]
}

function canMerge(item: Item): boolean {
  return (
    item.stack.count > 0 &&
    !item.infiniteAge &&
    (item.itemAge ?? 0) < DESPAWN_AGE &&
    item.pickupDelay !== 32767 &&
    item.stack.count < itemMaxCounts[item.stack.id]
  )
}

function tryMerge(w: RuleWorld, item: Item): void {
  const [x, y, z, maxX, maxY, maxZ] = boxOf(item)
  for (const other of w.entitiesInBox([x - 0.5, y, z - 0.5, maxX + 0.5, maxY, maxZ + 0.5], ITEMS)) {
    if (other.kind !== "item" || other === item || !canMerge(other)) continue
    const a = item.stack
    const b = other.stack
    if (
      a.id !== b.id ||
      a.count + b.count > itemMaxCounts[b.id] ||
      a.tag !== b.tag ||
      (a !== b && a.tag?.startsWith("["))
    ) {
      continue
    }
    const target = b.count < a.count ? item : other
    const source = target === item ? other : item
    const count = Math.min(
      Math.min(itemMaxCounts[target.stack.id], 64) - target.stack.count,
      source.stack.count,
    )
    target.stack = { ...target.stack, count: target.stack.count + count }
    source.stack = { ...source.stack, count: source.stack.count - count }
    target.pickupDelay = Math.max(target.pickupDelay, source.pickupDelay)
    // A newly spawned peer may not have taken its first tick yet.
    if (item.itemAge !== undefined) target.itemAge = Math.min(item.itemAge, other.itemAge ?? 0)
    w.logEntityMerge(target, source, count)
    if (source.stack.count === 0) {
      w.removeEntity(source)
      if (source === item) break
    }
  }
}

function slipperiness(w: RuleWorld, item: Item): number {
  const [x, y, z] = item.pos
  const support = item.supportingBlock
  const type = support && w.states.typeOf(w.getState([support[0], support[1], support[2]]))
  if (type && (blockTags.walls.has(type.id) || type.id.endsWith("_fence_gate"))) {
    return f(type.materials.slipperiness)
  }
  const pos: Pos = [
    support?.[0] ?? Math.floor(x),
    Math.floor(y - f(0.999999)),
    support?.[2] ?? Math.floor(z),
  ]
  return f(w.states.typeOf(w.getState(pos)).materials.slipperiness)
}

export function tickItem(w: RuleWorld, item: Item): void {
  if (item.stack.count === 0) {
    w.removeEntity(item)
    return
  }
  item.touchingWater = updateWaterState(w, item)
  if (item.touchingWater) item.fireTicks = 0
  // ItemEntity#tick calls Entity#baseTick before applying gravity or moving.
  if (item.fireTicks > 0) {
    if (isFireImmune(item)) {
      item.fireTicks = Math.max(0, item.fireTicks - 4)
    } else {
      if (item.fireTicks % 20 === 0) {
        damageEntity(w, item, "onFire", 1, () => {
          const [x, y, z] = item.pos
          return w.sample("drop", [Math.floor(x), Math.floor(y), Math.floor(z)])
        })
      }
      item.fireTicks--
    }
  }
  if (item.pickupDelay > 0 && item.pickupDelay !== 32767) item.pickupDelay--
  const previous = item.pos
  const [vx, vy, vz] = item.vel
  item.vel =
    item.touchingWater && fluidHeight(item) > WATER_THRESHOLD
      ? [vx * f(0.99), vy + (vy < f(0.06) ? f(0.0005) : 0), vz * f(0.99)]
      : [vx, vy - 0.04, vz]

  const [x, y, z, maxX, maxY, maxZ] = boxOf(item)
  const noClip = !isSpaceEmpty(w, item, [
    x + EPS,
    y + EPS,
    z + EPS,
    maxX - EPS,
    maxY - EPS,
    maxZ - EPS,
  ])
  if (noClip) {
    noclipItems.add(item)
    pushOutOfBlocks(w, item, item.pos[0], (y + maxY) / 2, item.pos[2])
  } else {
    noclipItems.delete(item)
  }
  const [dx, dy, dz] = item.vel
  if (!item.onGround || dx * dx + dz * dz > f(1e-5) || (item.ageMod40 + item.idMod4) % 4 === 0) {
    if (noClip) {
      item.pos = [previous[0] + dx, previous[1] + dy, previous[2] + dz]
      w.updateEntitySection(item)
    } else {
      move(w, item, item.vel)
    }
    const drag = item.onGround ? f(slipperiness(w, item) * f(0.98)) : f(0.98)
    const [a, b, c] = item.vel
    const vertical = b * 0.98
    item.vel = [a * drag, item.onGround && vertical < 0 ? vertical * -0.5 : vertical, c * drag]
  }
  const [px, py, pz] = item.pos
  const movedCell =
    Math.floor(previous[0]) !== Math.floor(px) ||
    Math.floor(previous[1]) !== Math.floor(py) ||
    Math.floor(previous[2]) !== Math.floor(pz)
  if (item.ageMod40 % (movedCell ? 2 : 40) === 0 && !w.isRemoved(item) && canMerge(item)) {
    tryMerge(w, item)
  }
  if (item.itemAge !== undefined && ++item.itemAge >= DESPAWN_AGE) w.removeEntity(item)
  item.touchingWater = updateWaterState(w, item)
  if (item.touchingWater) item.fireTicks = 0
}

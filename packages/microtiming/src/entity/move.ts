import { blockTags, MaterialField } from "../rules/materials"
import type { RuleWorld } from "../rules/registry"
import type { Pos } from "../wire"
import { isOnFire } from "./damage"
import { type Box, ENTITY_SIZE, type EntityState, type Vec3 } from "./types"

const EPS = 1e-7
const f = Math.fround
const OBSTACLES = ["obstacle"] as const
const CART_COLLISIONS = ["minecart", "hopper_minecart", "obstacle"] as const
const RAIL_IDS: Record<string, true> = {
  "minecraft:rail": true,
  "minecraft:powered_rail": true,
  "minecraft:detector_rail": true,
  "minecraft:activator_rail": true,
}
const AXES = [0, 1, 2] as const
const MAX = [3, 4, 5] as const

type Axis = (typeof AXES)[number]
type Moving = Exclude<EntityState, { kind: "obstacle" }>

export function boxOf(entity: EntityState): Box {
  if (entity.kind === "obstacle") return entity.box
  const [width, height] = ENTITY_SIZE[entity.kind]
  const r = f(f(width) / 2)
  const [x, y, z] = entity.pos
  return [x - r, y, z - r, x + r, y + f(height), z + r]
}

function* collidingBlocks(
  w: RuleWorld,
  entity: EntityState,
  box: Box,
): Generator<[Pos, readonly Box[]]> {
  const minX = Math.floor(box[0] - EPS) - 1
  const minY = Math.floor(box[1] - EPS) - 1
  const minZ = Math.floor(box[2] - EPS) - 1
  const maxX = Math.floor(box[3] + EPS) + 1
  const maxY = Math.floor(box[4] + EPS) + 1
  const maxZ = Math.floor(box[5] + EPS) + 1
  // CuboidBlockIterator advances X first, then Y, then Z.
  for (let z = minZ; z <= maxZ; z++) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const edges =
          Number(x === minX || x === maxX) +
          Number(y === minY || y === maxY) +
          Number(z === minZ || z === maxZ)
        if (edges === 3) continue
        const pos: Pos = [x, y, z]
        if (edges !== 0) {
          const { type, material } = w.states.get(w.getState(pos))
          if (
            type.id !== "minecraft:moving_piston" &&
            (edges === 2 ||
              !material[MaterialField.collision].some(
                (b) => b[0] < 0 || b[1] < 0 || b[2] < 0 || b[3] > 1 || b[4] > 1 || b[5] > 1,
              ))
          ) {
            continue
          }
        }
        const boxes = w.collisionBoxes(pos, entity)
        if (
          boxes.some(
            (b) =>
              b[0] < box[3] &&
              b[3] > box[0] &&
              b[1] < box[4] &&
              b[4] > box[1] &&
              b[2] < box[5] &&
              b[5] > box[2],
          )
        ) {
          yield [pos, boxes]
        }
      }
    }
  }
}

function clip(
  axis: Axis,
  box: Box,
  collisions: readonly (readonly Box[])[],
  distance: number,
): number {
  const a = axis === 0 ? 1 : 0
  const b = axis === 2 ? 1 : 2
  const near = box[axis] + EPS
  const far = box[MAX[axis]] - EPS
  for (const boxes of collisions) {
    if (Math.abs(distance) < EPS) return 0
    // A voxel shape selects the nearest occupied plane before updating the offset.
    // Its decomposed boxes are not necessarily enumerated in that axis order.
    let next = distance
    for (const shape of boxes) {
      if (
        shape[MAX[a]] <= box[a] + EPS ||
        shape[a] > box[MAX[a]] - EPS ||
        shape[MAX[b]] <= box[b] + EPS ||
        shape[b] > box[MAX[b]] - EPS
      ) {
        continue
      }
      if (distance > 0) {
        const gap = shape[axis] - box[MAX[axis]]
        if (shape[axis] > far && gap >= -EPS) next = Math.min(next, gap)
      } else {
        const gap = shape[MAX[axis]] - box[axis]
        if (shape[MAX[axis]] <= near && gap <= EPS) next = Math.max(next, gap)
      }
    }
    distance = next
  }
  return distance
}

function adjust(w: RuleWorld, entity: Moving, box: Box, [x, y, z]: Vec3): Vec3 {
  if (x === 0 && y === 0 && z === 0) return [x, y, z]
  const swept: Box = [
    box[0] + Math.min(0, x),
    box[1] + Math.min(0, y),
    box[2] + Math.min(0, z),
    box[3] + Math.max(0, x),
    box[4] + Math.max(0, y),
    box[5] + Math.max(0, z),
  ]
  const collisions: (readonly Box[])[] = []
  for (const other of w.entitiesInBox(
    [
      swept[0] - EPS,
      swept[1] - EPS,
      swept[2] - EPS,
      swept[3] + EPS,
      swept[4] + EPS,
      swept[5] + EPS,
    ],
    entity.kind === "minecart" || entity.kind === "hopper_minecart" ? CART_COLLISIONS : OBSTACLES,
  )) {
    if (other !== entity) collisions.push([boxOf(other)])
  }
  for (const [, boxes] of collidingBlocks(w, entity, swept)) collisions.push(boxes)
  if (collisions.length === 0) return [x, y, z]
  const zFirst = Math.abs(x) < Math.abs(z)
  if (y !== 0) {
    y = clip(1, box, collisions, y)
    if (y !== 0) box = [box[0], box[1] + y, box[2], box[3], box[4] + y, box[5]]
  }
  if (zFirst && z !== 0) {
    z = clip(2, box, collisions, z)
    if (z !== 0) box = [box[0], box[1], box[2] + z, box[3], box[4], box[5] + z]
  }
  if (x !== 0) {
    x = clip(0, box, collisions, x)
    if (!zFirst && x !== 0) box = [box[0] + x, box[1], box[2], box[3] + x, box[4], box[5]]
  }
  if (!zFirst && z !== 0) z = clip(2, box, collisions, z)
  return [x, y, z]
}

function supportAt(w: RuleWorld, entity: EntityState, box: Box, pos: Vec3): Pos | null {
  let nearest: Pos | null = null
  let distance = Infinity
  for (const [[x, y, z]] of collidingBlocks(w, entity, box)) {
    const dx = x + 0.5 - pos[0]
    const dy = y + 0.5 - pos[1]
    const dz = z + 0.5 - pos[2]
    const d = dx * dx + dy * dy + dz * dz
    // Vec3i.compareTo breaks ties by Y, Z, X; the greater position wins.
    if (
      d < distance ||
      (d === distance && nearest && (y - nearest[1] || z - nearest[2] || x - nearest[0]) > 0)
    ) {
      distance = d
      nearest = [x, y, z]
    }
  }
  return nearest
}

function yOffsetPos(w: RuleWorld, entity: Moving, offset: number): Pos {
  const y = Math.floor(entity.pos[1] - offset)
  const support = entity.supportingBlock
  if (support === null) return [Math.floor(entity.pos[0]), y, Math.floor(entity.pos[2])]
  const p: Pos = [support[0], support[1], support[2]]
  const { id } = w.states.typeOf(w.getState(p))
  if (
    (offset <= 0.5 && blockTags.fences.has(id)) ||
    blockTags.walls.has(id) ||
    id.endsWith("_fence_gate")
  ) {
    return p
  }
  p[1] = y
  return p
}

function hitsCell(start: Vec3, delta: Vec3, min: Pos, top: number): boolean {
  const max: Pos = [min[0] + 1, top, min[2] + 1]
  if (
    AXES.every((j) => {
      const v = start[j] + delta[j] * 0.001
      return v >= min[j] && v < max[j]
    })
  ) {
    return true
  }
  for (const axis of AXES) {
    const d = delta[axis]
    if (Math.abs(d) <= EPS) continue
    const t = ((d > 0 ? min[axis] : max[axis]) - start[axis]) / d
    if (
      t > 0 &&
      t < 1 &&
      AXES.every((j) => {
        if (j === axis) return true
        const p = start[j] + t * delta[j]
        return min[j] - EPS < p && p < max[j] + EPS
      })
    ) {
      return true
    }
  }
  return false
}

function resetsFall(w: RuleWorld, start: Vec3, end: Vec3): boolean {
  const delta: Vec3 = [end[0] - start[0], end[1] - start[1], end[2] - start[2]]
  const x = start[0] + EPS * (start[0] - end[0])
  const y = start[1] + EPS * (start[1] - end[1])
  const z = start[2] + EPS * (start[2] - end[2])
  const pos: Pos = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const dx = end[0] + EPS * delta[0] - x
  const dy = end[1] + EPS * delta[1] - y
  const dz = end[2] + EPS * delta[2] - z
  const sx = Math.sign(dx),
    sy = Math.sign(dy),
    sz = Math.sign(dz)
  const tx = sx === 0 ? Number.MAX_VALUE : sx / dx
  const ty = sy === 0 ? Number.MAX_VALUE : sy / dy
  const tz = sz === 0 ? Number.MAX_VALUE : sz / dz
  let ax = sx === 0 ? Infinity : tx * (sx > 0 ? pos[0] + 1 - x : x - pos[0])
  let ay = sy === 0 ? Infinity : ty * (sy > 0 ? pos[1] + 1 - y : y - pos[1])
  let az = sz === 0 ? Infinity : tz * (sz > 0 ? pos[2] + 1 - z : z - pos[2])
  for (;;) {
    const fluid = w.fluidAt(pos)
    if (
      blockTags.fallDamageResetting.has(w.states.typeOf(w.getState(pos)).id) &&
      hitsCell(start, delta, pos, pos[1] + 1)
    ) {
      return true
    }
    if (fluid !== null) {
      const height = w.fluidAt([pos[0], pos[1] + 1, pos[2]]) === null ? f(fluid[0] / 9) : 1
      if (hitsCell(start, delta, pos, pos[1] + height)) return true
    }
    if (ax > 1 && ay > 1 && az > 1) return false
    if (ax < ay && ax < az) {
      pos[0] += sx
      ax += tx
    } else if (ay < az) {
      pos[1] += sy
      ay += ty
    } else {
      pos[2] += sz
      az += tz
    }
  }
}

function touchesFire(w: RuleWorld, [minX, minY, minZ, maxX, maxY, maxZ]: Box): boolean {
  const inset = 1e-6
  const lastX = Math.floor(maxX - inset)
  const lastY = Math.floor(maxY - inset)
  const lastZ = Math.floor(maxZ - inset)
  for (let x = Math.floor(minX + inset); x <= lastX; x++) {
    for (let y = Math.floor(minY + inset); y <= lastY; y++) {
      for (let z = Math.floor(minZ + inset); z <= lastZ; z++) {
        const id = w.states.typeOf(w.getState([x, y, z])).id
        if (id === "minecraft:lava" || blockTags.fire.has(id)) return true
      }
    }
  }
  return false
}

export function move(w: RuleWorld, entity: EntityState, movement: Vec3): void {
  if (entity.kind === "obstacle") return
  let [x, y, z] = movement
  const slow = entity.slow
  if (slow && slow[0] * slow[0] + slow[1] * slow[1] + slow[2] * slow[2] > EPS) {
    x *= slow[0]
    y *= slow[1]
    z *= slow[2]
    entity.slow = null
    entity.vel = [0, 0, 0]
  }
  const [dx, dy, dz] = adjust(w, entity, boxOf(entity), [x, y, z])
  const distance = dx * dx + dy * dy + dz * dz
  if (distance > EPS) {
    const [px, py, pz] = entity.pos
    const next: Vec3 = [px + dx, py + dy, pz + dz]
    if (entity.fallDistance !== 0 && distance >= 1 && resetsFall(w, entity.pos, next)) {
      entity.fallDistance = 0
    }
    entity.pos = next
    w.updateEntitySection(entity)
  }

  const vertical = y !== dy
  entity.onGround = vertical && y < 0
  const [minX, minY, minZ, maxX, maxY, maxZ] = boxOf(entity)
  if (entity.onGround) {
    const bottom = minY - 1e-6
    let support = supportAt(w, entity, [minX, bottom, minZ, maxX, minY, maxZ], entity.pos)
    if (support === null && !entity.forceSupportUpdate) {
      support = supportAt(
        w,
        entity,
        [minX - dx, bottom, minZ - dz, maxX - dx, minY, maxZ - dz],
        entity.pos,
      )
    }
    entity.supportingBlock = support
    entity.forceSupportUpdate = support === null
  } else {
    entity.supportingBlock = null
    entity.forceSupportUpdate = false
  }

  const landing = yOffsetPos(w, entity, f(0.2))
  const state = w.getState(landing)
  const { behavior } = w.states.typeOf(state)
  if (entity.onGround) {
    if (entity.fallDistance > 0) behavior.onLandedUpon?.(w, landing, state, entity)
    entity.fallDistance = 0
  } else if (dy < 0) {
    entity.fallDistance = f(entity.fallDistance - f(dy))
  }
  if (w.isRemoved(entity)) return

  const clippedX = Math.abs(x - dx) >= 1e-5
  const clippedZ = Math.abs(z - dz) >= 1e-5
  if (clippedX || clippedZ) {
    entity.vel = [clippedX ? 0 : entity.vel[0], entity.vel[1], clippedZ ? 0 : entity.vel[2]]
  }
  if (vertical) {
    if (behavior.onEntityLand) behavior.onEntityLand(w, entity)
    else entity.vel = [entity.vel[0], 0, entity.vel[2]]
  }
  if (entity.onGround) behavior.onSteppedOn?.(w, landing, state, entity)
  const lastX = Math.floor(maxX - EPS)
  const lastY = Math.floor(maxY - EPS)
  const lastZ = Math.floor(maxZ - EPS)
  for (let bx = Math.floor(minX + EPS); bx <= lastX; bx++) {
    for (let by = Math.floor(minY + EPS); by <= lastY; by++) {
      for (let bz = Math.floor(minZ + EPS); bz <= lastZ; bz++) {
        const p: Pos = [bx, by, bz]
        const s = w.getState(p)
        w.states.typeOf(s).behavior.onEntityCollision?.(w, p, s, entity)
      }
    }
  }

  const type = w.states.typeOf(
    w.getState([Math.floor(entity.pos[0]), Math.floor(entity.pos[1]), Math.floor(entity.pos[2])]),
  )
  const onRail =
    (entity.kind === "minecart" || entity.kind === "hopper_minecart") &&
    Object.hasOwn(RAIL_IDS, type.id)
  if (!onRail) {
    let mult = f(type.materials.velocityMultiplier)
    if (mult === 1 && type.id !== "minecraft:water" && type.id !== "minecraft:bubble_column") {
      mult = f(
        w.states.typeOf(
          w.getState(yOffsetPos(w, entity, f(entity.kind === "item" ? 0.999999 : 0.500001))),
        ).materials.velocityMultiplier,
      )
    }
    if (mult !== 1) entity.vel = [entity.vel[0] * mult, entity.vel[1], entity.vel[2] * mult]
  }

  // Entity#move tests for fire after collision hooks, contracting the box by 1e-6.
  if (entity.fireTicks <= 0 && entity.fireTicks !== -1 && !touchesFire(w, boxOf(entity))) {
    entity.fireTicks = -1
  }
  if ((entity.touchingWater || type.id === "minecraft:bubble_column") && isOnFire(entity)) {
    entity.fireTicks = -1
  }
}

export function isSpaceEmpty(w: RuleWorld, entity: EntityState, box: Box): boolean {
  if (!collidingBlocks(w, entity, box).next().done) return false
  const [x, y, z, maxX, maxY, maxZ] = box
  if ((maxX - x + (maxY - y) + (maxZ - z)) / 3 < EPS) return true
  return !w
    .entitiesInBox(
      [x - EPS, y - EPS, z - EPS, maxX + EPS, maxY + EPS, maxZ + EPS],
      entity.kind === "minecart" || entity.kind === "hopper_minecart" ? CART_COLLISIONS : OBSTACLES,
    )
    .some((other) => other !== entity)
}

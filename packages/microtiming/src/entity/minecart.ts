import { collectHopperMinecart } from "../rules/hopper"
import { comparatorFullness } from "../rules/inventory"
import { MaterialField, MaterialFlag } from "../rules/materials"
import type { RuleWorld, StateId } from "../rules/registry"
import type { Pos } from "../wire"
import { offset, OFFSET } from "../world/geometry"
import { updateWaterState } from "./fluid"
import { boxOf, move } from "./move"
import type { EntityState, Vec3 } from "./types"

type Cart = Extract<EntityState, { kind: "minecart" | "hopper_minecart" }>

const f = Math.fround
const EPS = 1e-7
const CARTS = ["minecart", "hopper_minecart"] as const
const RAIL_IDS: Record<string, true> = {
  "minecraft:rail": true,
  "minecraft:powered_rail": true,
  "minecraft:detector_rail": true,
  "minecraft:activator_rail": true,
}
const ENDS: Record<string, readonly [Vec3, Vec3]> = {
  north_south: [OFFSET.north, OFFSET.south],
  east_west: [OFFSET.west, OFFSET.east],
  ascending_east: [[-1, -1, 0], OFFSET.east],
  ascending_west: [OFFSET.west, [1, -1, 0]],
  ascending_north: [OFFSET.north, [0, -1, 1]],
  ascending_south: [[0, -1, -1], OFFSET.south],
  south_east: [OFFSET.south, OFFSET.east],
  south_west: [OFFSET.south, OFFSET.west],
  north_west: [OFFSET.north, OFFSET.west],
  north_east: [OFFSET.north, OFFSET.east],
}

function railAt(w: RuleWorld, [x, y, z]: Vec3) {
  const pos: Pos = [Math.floor(x), Math.floor(y) - 1, Math.floor(z)]
  let state = w.getState(pos)
  if (!Object.hasOwn(RAIL_IDS, w.states.typeOf(state).id)) {
    pos[1]++
    state = w.getState(pos)
  }
  const id = w.states.typeOf(state).id
  if (!Object.hasOwn(RAIL_IDS, id)) return null
  return { pos, state, id }
}

// Projects to the horizontal rail segment and returns the corresponding height on that segment.
function snap([x, , z]: Vec3, [i, j, k]: Pos, [a, b]: readonly [Vec3, Vec3]): Vec3 {
  const startX = i + 0.5 + a[0] * 0.5
  const startY = j + 0.0625 + a[1] * 0.5
  const startZ = k + 0.5 + a[2] * 0.5
  const dx = i + 0.5 + b[0] * 0.5 - startX
  const dy = (j + 0.0625 + b[1] * 0.5 - startY) * 2
  const dz = k + 0.5 + b[2] * 0.5 - startZ
  const t = dx === 0 ? z - k : dz === 0 ? x - i : ((x - startX) * dx + (z - startZ) * dz) * 2
  return [startX + dx * t, startY + dy * t + (dy < 0 ? 1 : dy > 0 ? 0.5 : 0), startZ + dz * t]
}

function moveOffRail(w: RuleWorld, cart: Cart, max: number): void {
  const [x, y, z] = cart.vel
  const damp = cart.onGround ? 0.5 : 1
  cart.vel = [
    Math.min(max, Math.max(-max, x)) * damp,
    y * damp,
    Math.min(max, Math.max(-max, z)) * damp,
  ]
  move(w, cart, cart.vel)
  if (!cart.onGround) {
    const [vx, vy, vz] = cart.vel
    cart.vel = [vx * 0.95, vy * 0.95, vz * 0.95]
  }
}

function moveOnRail(
  w: RuleWorld,
  cart: Cart,
  pos: Pos,
  state: StateId,
  id: string,
  max: number,
): void {
  cart.fallDistance = 0
  const shape = w.states.prop(state, "shape")
  // Every vanilla rail shape is in ENDS.
  const ends = ENDS[shape]!
  const [a, b] = ends
  const [sx, oldY, sz] = snap(cart.pos, pos, ends)
  const rise = b[1] - a[1]
  const ascent = 0.0078125 * (cart.touchingWater ? 0.2 : 1)
  let [vx, vy, vz] = cart.vel
  let dx = b[0] - a[0]
  let dz = b[2] - a[2]
  vx -= (dx / 2) * rise * ascent
  vz -= (dz / 2) * rise * ascent
  if (vx * dx + vz * dz < 0) {
    dx = -dx
    dz = -dz
  }
  const length = Math.sqrt(dx * dx + dz * dz)
  const speed = Math.min(2, Math.sqrt(vx * vx + vz * vz))
  vx = (speed * dx) / length
  vz = (speed * dz) / length
  const powered = id === "minecraft:powered_rail" && w.states.prop(state, "powered") === "true"
  if (id === "minecraft:powered_rail" && !powered) {
    const stop = Math.sqrt(vx * vx + vz * vz) < 0.03
    vx = stop ? 0 : vx * 0.5
    vz = stop ? 0 : vz * 0.5
    vy = 0
  }
  cart.vel = [vx, vy, vz]
  cart.pos = [sx, pos[1] + Math.abs(rise), sz]
  w.updateEntitySection(cart)
  move(w, cart, [Math.min(max, Math.max(-max, vx)), 0, Math.min(max, Math.max(-max, vz))])
  const [x, y, z] = cart.pos
  const crossX = Math.floor(x) - pos[0]
  const crossZ = Math.floor(z) - pos[2]
  for (const [ex, ey, ez] of ends) {
    if (ey !== 0 && crossX === ex && crossZ === ez) {
      cart.pos = [x, y + ey, z]
      w.updateEntitySection(cart)
      break
    }
  }

  let drag = 0.96
  if (cart.kind === "hopper_minecart") {
    drag = f(f(0.98) + f((15 - comparatorFullness(cart.items)) * f(0.001)))
    if (cart.touchingWater) drag = f(drag * f(0.95))
  }
  vx = cart.vel[0] * drag
  vz = cart.vel[2] * drag
  if (cart.kind === "minecart" && cart.touchingWater) {
    vx *= f(0.95)
    vz *= f(0.95)
  }
  const next = railAt(w, cart.pos)
  if (next) {
    // Rail lookup succeeded, so its state has a vanilla rail shape.
    const newY = snap(cart.pos, next.pos, ENDS[w.states.prop(next.state, "shape")]!)[1]
    const horizontal = Math.sqrt(vx * vx + vz * vz)
    if (horizontal > 0) {
      const scale = (horizontal + (oldY - newY) * 0.05) / horizontal
      vx *= scale
      vz *= scale
    }
    cart.pos = [x, newY, z]
    w.updateEntitySection(cart)
  }
  if (crossX !== 0 || crossZ !== 0) {
    const horizontal = Math.sqrt(vx * vx + vz * vz)
    vx = horizontal * crossX
    vz = horizontal * crossZ
  }
  if (powered) {
    const horizontal = Math.sqrt(vx * vx + vz * vz)
    if (horizontal > 0.01) {
      vx += (vx / horizontal) * 0.06
      vz += (vz / horizontal) * 0.06
    } else if (shape === "east_west" || shape === "north_south") {
      const [first, second] =
        shape === "east_west" ? (["west", "east"] as const) : (["north", "south"] as const)
      const solid = MaterialFlag.solidBlock
      const start =
        w.states.get(w.getState(offset(pos, first))).material[MaterialField.flags] & solid
      const end =
        !start &&
        w.states.get(w.getState(offset(pos, second))).material[MaterialField.flags] & solid
      if (start || end) {
        if (shape === "east_west") vx = start ? 0.02 : -0.02
        else vz = start ? 0.02 : -0.02
      }
    }
  }
  cart.vel = [vx, 0, vz]
}

const bits = new DataView(new ArrayBuffer(8))

// MathHelper.atan2 uses one fast inverse-square-root iteration, then a rounded arcsine.
function railAtan2(y: number, x: number, square: number): number {
  bits.setFloat64(0, square)
  bits.setBigUint64(0, 6910469410427058090n - (bits.getBigUint64(0) >> 1n))
  const estimate = bits.getFloat64(0)
  const inv = estimate * (1.5 - 0.5 * square * estimate * estimate)
  const swap = Math.abs(y) > Math.abs(x)
  const a = Math.abs(swap ? y : x) * inv
  const b = Math.abs(swap ? x : y) * inv
  const rounder = 2 ** 44
  const rounded = rounder + b - rounder
  const arc = Math.asin(rounded)
  const error = b * Math.cos(arc) - a * rounded
  let angle = arc + (6 + error * error) * error * (1 / 6)
  if (swap) angle = Math.PI / 2 - angle
  if (x < 0) angle = Math.PI - angle
  return y < 0 ? -angle : angle
}

function pushAway(cart: Cart, other: Cart): void {
  const x = other.pos[0] - cart.pos[0]
  const z = other.pos[2] - cart.pos[2]
  const square = x * x + z * z
  if (square < f(1e-4)) return
  const distance = Math.sqrt(square)
  const dx = x / distance
  const dz = z / distance
  // MathHelper uses float entries from a 65536-step sine table, with different truncation for cos.
  const angle = f(f(cart.yaw * f(Math.PI / 180)) * f(10430.378))
  const cos = f(Math.sin(((Math.trunc(f(angle + f(16384))) & 65535) * Math.PI * 2) / 65536))
  const sin = f(Math.sin(((Math.trunc(angle) & 65535) * Math.PI * 2) / 65536))
  const norm = Math.sqrt(cos * cos + sin * sin)
  if (Math.abs(dx * (cos / norm) + dz * (sin / norm)) < f(0.8)) return
  const inverse = Math.min(1 / distance, 1)
  const pushX = dx * inverse * f(0.1) * 0.5
  const pushZ = dz * inverse * f(0.1) * 0.5
  const [a, b, c] = cart.vel
  const [d, e, g] = other.vel
  const avgX = (a + d) / 2
  const avgZ = (c + g) / 2
  cart.vel = [a * 0.2 + (avgX - pushX), b, c * 0.2 + (avgZ - pushZ)]
  other.vel = [d * 0.2 + (avgX + pushX), e, g * 0.2 + (avgZ + pushZ)]
}

export function tickMinecart(w: RuleWorld, cart: Cart): void {
  if (cart.wobble > 0) cart.wobble = f(cart.wobble - 1)
  const previous = cart.pos
  const oldYaw = cart.yaw
  const [vx, vy, vz] = cart.vel
  cart.vel = [vx, vy - (cart.touchingWater ? 0.005 : 0.04), vz]
  const max = (cart.touchingWater ? 4 : 8) / 20
  const rail = railAt(w, previous)
  if (rail) {
    moveOnRail(w, cart, rail.pos, rail.state, rail.id, max)
    if (cart.kind === "hopper_minecart" && rail.id === "minecraft:activator_rail") {
      cart.enabled = w.states.prop(rail.state, "powered") !== "true"
    }
  } else {
    moveOffRail(w, cart, max)
  }

  // Entity.move checks collisions before the final rail snap; vanilla checks the final box again.
  const [x, y, z, maxX, maxY, maxZ] = boxOf(cart)
  for (let i = Math.floor(x + EPS); i <= Math.floor(maxX - EPS); i++) {
    for (let j = Math.floor(y + EPS); j <= Math.floor(maxY - EPS); j++) {
      for (let k = Math.floor(z + EPS); k <= Math.floor(maxZ - EPS); k++) {
        const pos: Pos = [i, j, k]
        const state = w.getState(pos)
        w.states.typeOf(state).behavior.onEntityCollision?.(w, pos, state, cart)
      }
    }
  }

  const dx = previous[0] - cart.pos[0]
  const dz = previous[2] - cart.pos[2]
  const square = dx * dx + dz * dz
  if (square > 0.001) {
    cart.yaw = f((railAtan2(dz, dx, square) * 180) / Math.PI)
    if (cart.yawFlipped) cart.yaw = f(cart.yaw + f(180))
  }
  let turn = f(f(cart.yaw - oldYaw) % f(360))
  if (turn >= f(180)) turn = f(turn - f(360))
  if (turn < f(-180)) turn = f(turn + f(360))
  if (turn < -170 || turn >= 170) {
    cart.yaw = f(cart.yaw + f(180))
    cart.yawFlipped = !cart.yawFlipped
  }
  cart.yaw = f(cart.yaw % f(360))

  // Rideable carts push others only while moving (`horizontalLengthSquared > 0.01`).
  const [mx, , mz] = cart.vel
  const range = f(0.2)
  const pushing = cart.kind === "hopper_minecart" || mx * mx + mz * mz > 0.01
  for (const other of pushing
    ? w.entitiesInBox([x - range, y, z - range, maxX + range, maxY, maxZ + range], CARTS)
    : []) {
    if (other !== cart && (other.kind === "minecart" || other.kind === "hopper_minecart")) {
      pushAway(other, cart)
    }
  }
  cart.touchingWater = updateWaterState(w, cart)
  if (cart.touchingWater) cart.fireTicks = 0
  if (cart.kind === "hopper_minecart" && cart.enabled && !w.isRemoved(cart)) {
    collectHopperMinecart(w, cart)
  }
}

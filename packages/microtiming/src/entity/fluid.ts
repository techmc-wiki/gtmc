import { MaterialField, MaterialFlag } from "../rules/materials"
import type { RuleWorld } from "../rules/registry"
import type { Dir, Pos } from "../wire"
import { offset, OFFSET } from "../world/geometry"
import { boxOf } from "./move"
import type { EntityState, FluidState, Vec3 } from "./types"

const HORIZONTAL: readonly Dir[] = ["north", "east", "south", "west"]
const heights = new WeakMap<EntityState, number>()
const f = Math.fround

export function fluidHeight(entity: EntityState): number {
  return heights.get(entity) ?? 0
}

function height(fluid: FluidState): number {
  return f(fluid[0] / 9)
}

function normalize(x: number, y: number, z: number): Vec3 {
  const length = Math.sqrt(x * x + y * y + z * z)
  return length < 1e-4 ? [0, 0, 0] : [x / length, y / length, z / length]
}

function flowBlocked(w: RuleWorld, pos: Pos, dir: Dir): boolean {
  if (w.fluidAt(pos) !== null) return false
  const state = w.getState(pos)
  const { id } = w.states.typeOf(state)
  return (
    id !== "minecraft:ice" &&
    id !== "minecraft:frosted_ice" &&
    w.isSideSolidFullSquare(pos, dir, state)
  )
}

function velocity(w: RuleWorld, pos: Pos, fluid: FluidState): Vec3 {
  let x = 0
  let z = 0
  const here = height(fluid)
  for (const dir of HORIZONTAL) {
    const side = offset(pos, dir)
    const other = w.fluidAt(side)
    let gradient = 0
    if (other !== null) {
      gradient = f(here - height(other))
    } else if (
      !(w.states.get(w.getState(side)).material[MaterialField.flags] & MaterialFlag.blocksMovement)
    ) {
      const below = w.fluidAt(offset(side, "down"))
      if (below !== null) gradient = f(here - f(height(below) - f(0.8888889)))
    }
    x += OFFSET[dir][0] * gradient
    z += OFFSET[dir][2] * gradient
  }
  if (fluid[1]) {
    for (const dir of HORIZONTAL) {
      const side = offset(pos, dir)
      if (flowBlocked(w, side, dir) || flowBlocked(w, offset(side, "up"), dir)) {
        const [nx, , nz] = normalize(x, 0, z)
        return normalize(nx, -6, nz)
      }
    }
  }
  return normalize(x, 0, z)
}

function updateMovementInFluid(
  w: RuleWorld,
  entity: Exclude<EntityState, { kind: "obstacle" }>,
): boolean {
  const box = boxOf(entity)
  const minY = box[1] + 0.001
  const maxX = Math.ceil(box[3] - 0.001)
  const maxY = Math.ceil(box[4] - 0.001)
  const maxZ = Math.ceil(box[5] - 0.001)
  let depth = 0
  let count = 0
  let vx = 0
  let vy = 0
  let vz = 0
  for (let x = Math.floor(box[0] + 0.001); x < maxX; x++) {
    for (let y = Math.floor(minY); y < maxY; y++) {
      for (let z = Math.floor(box[2] + 0.001); z < maxZ; z++) {
        const pos: Pos = [x, y, z]
        const fluid = w.fluidAt(pos)
        if (fluid === null) continue
        const surface = y + (w.fluidAt(offset(pos, "up")) === null ? height(fluid) : 1)
        if (surface < minY) continue
        depth = Math.max(surface - minY, depth)
        const [dx, dy, dz] = velocity(w, pos, fluid)
        const scale = depth < 0.4 ? depth : 1
        vx += dx * scale
        vy += dy * scale
        vz += dz * scale
        count++
      }
    }
  }
  if (Math.sqrt(vx * vx + vy * vy + vz * vz) > 0) {
    const scale = 1 / count
    const [nx, ny, nz] = normalize(vx * scale, vy * scale, vz * scale)
    const [x, y, z] = entity.vel
    // A non-player's normalized flow is either zero or 0.014 long, so the vanilla
    // minimum-push branch (normalize again to 0.0045) cannot change that vector.
    entity.vel = [x + nx * 0.014, y + ny * 0.014, z + nz * 0.014]
  }
  heights.set(entity, depth)
  return count > 0
}

export function updateWaterState(w: RuleWorld, entity: EntityState): boolean {
  if (entity.kind === "obstacle") return false
  const touching = updateMovementInFluid(w, entity)
  if (touching) entity.fallDistance = 0
  return touching
}

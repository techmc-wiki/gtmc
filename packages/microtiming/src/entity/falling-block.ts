import { blockTags, MaterialField, MaterialFlag } from "../rules/materials"
import { AIR, type RuleWorld, type StateId, WORLD_MIN_Y, WORLD_TOP_Y } from "../rules/registry"
import type { Pos } from "../wire"
import { offset } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { dropEntityStack } from "./drop"
import { move } from "./move"
import type { EntityState } from "./types"

type FallingBlock = Extract<EntityState, { kind: "falling_block" }>
const FALL_THROUGH = MaterialFlag.air | MaterialFlag.liquid | MaterialFlag.replaceable

/** `FallingBlockEntity#spawnFromBlock`: restore the fluid before spawning the entity. */
export function spawnFromBlock(w: RuleWorld, pos: Pos, state: StateId): void {
  const [x, y, z] = pos
  const waterlogged = w.states.prop(state, "waterlogged") === "true"
  const block = w.states.with(state, "waterlogged", "false")
  w.setBlockState(pos, waterlogged ? w.states.parse("minecraft:water[level=0]") : AIR, NOTIFY_ALL)
  w.spawnEntity({
    kind: "falling_block",
    block,
    pos: [x + 0.5, y, z + 0.5],
    vel: [0, 0, 0],
    time: 0,
    dropItem: true,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  })
}

function dropBlock(w: RuleWorld, entity: FallingBlock, pos: Pos, id: string): void {
  dropEntityStack(w, entity, { id, count: 1, tag: null }, w.sample("drop", pos))
}

function land(w: RuleWorld, entity: FallingBlock, pos: Pos, id: string): void {
  const target = w.states.get(w.getState(pos))
  const [x, y, z] = entity.vel
  entity.vel = [x * 0.7, y * -0.5, z * 0.7]
  if (target.type.id === "minecraft:moving_piston") return

  const below = w.states.get(w.getState(offset(pos, "down")))
  if (
    target.material[MaterialField.flags] & MaterialFlag.replaceable &&
    !(below.material[MaterialField.flags] & FALL_THROUGH) &&
    !blockTags.fire.has(below.type.id) &&
    w.states.typeOf(entity.block).behavior.canPlaceAt?.(w, pos, entity.block)
  ) {
    // FallingBlockEntity#tick checks Fluids.WATER, not FLOWING_WATER.
    const fluid = target.material[MaterialField.fluid]
    if (fluid?.[0] === 8 && !fluid[1]) {
      entity.block = w.states.with(entity.block, "waterlogged", "true")
    }
    if (w.setBlockState(pos, entity.block, NOTIFY_ALL)) {
      w.removeEntity(entity)
      return
    }
    if (!entity.dropItem) return
  }
  w.removeEntity(entity)
  if (entity.dropItem) dropBlock(w, entity, pos, id)
}

/** `FallingBlockEntity#tick`, with only scaffolding as a reachable payload. */
export function tickFallingBlock(w: RuleWorld, entity: FallingBlock): void {
  const { type, material } = w.states.get(entity.block)
  if (material[MaterialField.flags] & MaterialFlag.air) {
    w.removeEntity(entity)
    return
  }
  entity.time++
  const [vx, vy, vz] = entity.vel
  entity.vel = [vx, vy - 0.04, vz]
  move(w, entity, entity.vel)
  if (entity.onGround || entity.time > 100) {
    const [x, y, z] = entity.pos
    const pos: Pos = [Math.floor(x), Math.floor(y), Math.floor(z)]
    if (entity.onGround) {
      land(w, entity, pos, type.id)
    } else if (entity.time > 600 || pos[1] <= WORLD_MIN_Y || pos[1] > WORLD_TOP_Y) {
      if (entity.dropItem) dropBlock(w, entity, pos, type.id)
      w.removeEntity(entity)
    }
  }
  const [x, y, z] = entity.vel
  entity.vel = [x * 0.98, y * 0.98, z * 0.98]
}

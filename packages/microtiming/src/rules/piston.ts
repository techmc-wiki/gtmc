import { SimError } from "../errors"
import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE, samePos } from "../world/geometry"
import { hashIterationOrder } from "../world/java"
import { FORCE_STATE, MOVED, NOTIFY_ALL, NOTIFY_LISTENERS, NO_REDRAW } from "../world/world"
import { faceBit, type Material, MaterialField, MaterialFlag } from "./materials"
import { emittedPower, VALUES_ORDER } from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  FaceSupport,
  type RuleWorld,
  type StateId,
  WORLD_MIN_Y,
  WORLD_TOP_Y,
} from "./registry"

const PISTON = "minecraft:piston"
const STICKY_PISTON = "minecraft:sticky_piston"
const HEAD = "minecraft:piston_head"
const MOVING = "minecraft:moving_piston"
const SLIME = "minecraft:slime_block"
const HONEY = "minecraft:honey_block"
const MAX_MOVABLE_BLOCKS = 12
const UPDATE_DEPTH = 512
const DEFAULT_BORDER_RADIUS = 29_999_984

const IMMOVABLE: Record<string, true> = {
  "minecraft:obsidian": true,
  "minecraft:crying_obsidian": true,
  "minecraft:respawn_anchor": true,
  "minecraft:reinforced_deepslate": true,
}

const facingOf = (w: RuleWorld, state: StateId) => w.states.prop(state, "facing") as Dir
const isBase = (id: string) => id === PISTON || id === STICKY_PISTON
const isSticky = (id: string) => id === SLIME || id === HONEY

function shouldExtend(w: RuleWorld, pos: Pos, facing: Dir): boolean {
  for (const dir of VALUES_ORDER) {
    if (dir !== facing && emittedPower(w, offset(pos, dir), dir) > 0) return true
  }
  if (emittedPower(w, pos, "down") > 0) return true
  const above = offset(pos, "up")
  return VALUES_ORDER.some((dir) => dir !== "down" && emittedPower(w, offset(above, dir), dir) > 0)
}

function isMovable(
  w: RuleWorld,
  state: StateId,
  pos: Pos,
  dir: Dir,
  canBreak: boolean,
  pistonDir: Dir,
): boolean {
  const [x, y, z] = pos
  if (
    y < WORLD_MIN_Y ||
    y >= WORLD_TOP_Y ||
    x < -DEFAULT_BORDER_RADIUS ||
    x >= DEFAULT_BORDER_RADIUS ||
    z < -DEFAULT_BORDER_RADIUS ||
    z >= DEFAULT_BORDER_RADIUS
  ) {
    return false
  }
  const { type, material, props } = w.states.get(state)
  const flags = material[MaterialField.flags]
  if (flags & MaterialFlag.air) return true
  if (Object.hasOwn(IMMOVABLE, type.id)) return false
  if ((dir === "down" && y === WORLD_MIN_Y) || (dir === "up" && y === WORLD_TOP_Y - 1)) return false
  if (isBase(type.id)) {
    if (props.extended === "true") return false
  } else {
    if (material[MaterialField.hardness] === -1) return false
    switch (material[MaterialField.pistonBehavior]) {
      case "BLOCK":
        return false
      case "DESTROY":
        return canBreak
      case "PUSH_ONLY":
        return dir === pistonDir
    }
  }
  return !(flags & MaterialFlag.blockEntity)
}

function sticks(a: string, b: string): boolean {
  return (
    !((a === SLIME && b === HONEY) || (a === HONEY && b === SLIME)) && (isSticky(a) || isSticky(b))
  )
}

/** `PistonHandler`; moved blocks are accumulated from the piston outward, then consumed in reverse. */
class PistonHandler {
  readonly moved: Pos[] = []
  readonly broken: Pos[] = []
  readonly direction: Dir
  private readonly back: Dir

  constructor(
    private readonly w: RuleWorld,
    private readonly piston: Pos,
    private readonly facing: Dir,
    private readonly extending: boolean,
  ) {
    this.direction = extending ? facing : OPPOSITE[facing]
    this.back = OPPOSITE[this.direction]
  }

  calculatePush(): boolean {
    const w = this.w
    const pos = offset(this.piston, this.facing, this.extending ? 1 : 2)
    const state = w.getState(pos)
    if (!isMovable(w, state, pos, this.direction, false, this.facing)) {
      if (
        !this.extending ||
        w.states.get(state).material[MaterialField.pistonBehavior] !== "DESTROY"
      ) {
        return false
      }
      this.broken.push(pos)
      return true
    }
    if (!this.tryMove(pos, this.direction)) return false
    for (const moved of this.moved) {
      if (isSticky(w.states.typeOf(w.getState(moved)).id) && !this.tryAdjacent(moved)) return false
    }
    return true
  }

  private tryMove(pos: Pos, from: Dir): boolean {
    const { w, direction, back, moved, piston } = this
    let state = w.getState(pos)
    if (
      state === AIR ||
      !isMovable(w, state, pos, direction, false, from) ||
      samePos(pos, piston) ||
      moved.some((p) => samePos(pos, p))
    ) {
      return true
    }

    let count = 1
    if (count + moved.length > MAX_MOVABLE_BLOCKS) return false
    while (isSticky(w.states.typeOf(state).id)) {
      const behind = offset(pos, back, count)
      const previous = state
      state = w.getState(behind)
      if (
        state === AIR ||
        !sticks(w.states.typeOf(previous).id, w.states.typeOf(state).id) ||
        !isMovable(w, state, behind, direction, false, back) ||
        samePos(behind, piston)
      ) {
        break
      }
      if (++count + moved.length > MAX_MOVABLE_BLOCKS) return false
    }
    for (let i = count - 1; i >= 0; i--) moved.push(offset(pos, back, i))

    for (let distance = 1; ; distance++) {
      const ahead = offset(pos, direction, distance)
      const collision = moved.findIndex((p) => samePos(ahead, p))
      if (collision >= 0) {
        // `setMovedBlocks`: insert the new tail at the collision, ahead of the old chain.
        moved.splice(collision, 0, ...moved.splice(moved.length - count))
        for (let i = 0; i <= collision + count; i++) {
          const p = moved[i]!
          if (isSticky(w.states.typeOf(w.getState(p)).id) && !this.tryAdjacent(p)) return false
        }
        return true
      }
      state = w.getState(ahead)
      if (state === AIR) return true
      if (!isMovable(w, state, ahead, direction, true, direction) || samePos(ahead, piston)) {
        return false
      }
      if (w.states.get(state).material[MaterialField.pistonBehavior] === "DESTROY") {
        this.broken.push(ahead)
        return true
      }
      if (moved.length >= MAX_MOVABLE_BLOCKS) return false
      moved.push(ahead)
      count++
    }
  }

  private tryAdjacent(pos: Pos): boolean {
    const id = this.w.states.typeOf(this.w.getState(pos)).id
    for (const dir of VALUES_ORDER) {
      if (dir === this.direction || dir === this.back) continue
      const neighbor = offset(pos, dir)
      const next = this.w.states.typeOf(this.w.getState(neighbor)).id
      if (sticks(next, id) && !this.tryMove(neighbor, dir)) return false
    }
    return true
  }
}

function tryMove(w: RuleWorld, pos: Pos, state: StateId) {
  const facing = facingOf(w, state)
  const powered = shouldExtend(w, pos, facing)
  const extended = w.states.prop(state, "extended") === "true"
  const type = w.states.typeOf(state)
  const data = VALUES_ORDER.indexOf(facing)
  if (powered && !extended) {
    if (new PistonHandler(w, pos, facing, true).calculatePush()) w.addBlockEvent(pos, type, 0, data)
  } else if (!powered && extended) {
    const front = offset(pos, facing, 2)
    const there = w.getState(front)
    const motion = w.getPiston(front)
    const drop =
      w.states.typeOf(there).id === MOVING &&
      facingOf(w, there) === facing &&
      motion?.extending &&
      (motion.lastProgress === 0 || w.getTime() === motion.savedWorldTime || w.isInBlockTick())
    w.addBlockEvent(pos, type, drop ? 2 : 1, data)
  }
}

function move(
  w: RuleWorld,
  pos: Pos,
  facing: Dir,
  extending: boolean,
  pistonType: string,
): boolean {
  const { states } = w
  const head = offset(pos, facing)
  if (!extending && states.typeOf(w.getState(head)).id === HEAD) {
    w.setBlockState(head, AIR, NO_REDRAW | FORCE_STATE)
  }

  const handler = new PistonHandler(w, pos, facing, extending)
  if (!handler.calculatePush()) return false
  const { moved, broken, direction } = handler
  const movingType = states.ruleset.type(MOVING)!
  const payloadMotion =
    moved.length > 0 ? states.intern(movingType, { facing, type: "normal" }) : AIR
  const pushed = moved.map((p) => {
    const state = w.getState(p)
    const { id } = states.typeOf(state)
    if (id === "minecraft:powered_rail" || id === "minecraft:activator_rail") {
      throw new SimError("E_UNSUPPORTED_MECHANISM", "rail moved by piston is v2", { pos: p })
    }
    return { pos: p, state, occupied: false }
  })
  const updates: [Pos, StateId][] = []

  for (let i = broken.length - 1; i >= 0; i--) {
    const p = broken[i]!
    updates.push([p, w.getState(p)])
    w.setBlockState(p, AIR, NOTIFY_LISTENERS | FORCE_STATE)
  }
  for (let i = moved.length - 1; i >= 0; i--) {
    const p = moved[i]!
    updates.push([p, w.getState(p)])
    const dest = offset(p, direction)
    const overwritten = pushed.find((entry) => samePos(entry.pos, dest))
    if (overwritten) overwritten.occupied = true
    w.setBlockState(dest, payloadMotion, NO_REDRAW | MOVED)
    w.addPiston(dest, { pushed: pushed[i]!.state, facing, extending, source: false })
  }

  const headType = states.ruleset.type(HEAD)!
  if (extending) {
    const pushedHead = states.intern(headType, { facing, type: pistonType, short: "false" })
    const movingHead = states.intern(movingType, { facing, type: pistonType })
    const overwritten = pushed.find((entry) => samePos(entry.pos, head))
    if (overwritten) overwritten.occupied = true
    w.setBlockState(head, movingHead, NO_REDRAW | MOVED)
    w.addPiston(head, { pushed: pushedHead, facing, extending: true, source: true })
  }

  const hashOrder = hashIterationOrder(pushed, (entry) => entry.pos)
  for (const { pos: p, occupied } of hashOrder) {
    if (!occupied) w.setBlockState(p, AIR, NOTIFY_LISTENERS | FORCE_STATE | MOVED)
  }
  for (const { pos: p, occupied, state } of hashOrder) {
    if (occupied) continue
    states.typeOf(state).behavior.prepare?.(w, p, state, NOTIFY_LISTENERS, UPDATE_DEPTH)
    w.updateShapes(p, AIR, NOTIFY_LISTENERS, UPDATE_DEPTH)
  }
  for (const [i, [p, state]] of updates.entries()) {
    const type = states.typeOf(state)
    if (i < broken.length) type.behavior.prepare?.(w, p, state, NOTIFY_LISTENERS, UPDATE_DEPTH)
    w.updateNeighborsAlways(p, type)
  }
  if (extending) w.updateNeighborsAlways(head, headType)
  return true
}

const baseBehavior: BlockBehavior = {
  neighborUpdate: tryMove,
  onBlockAdded(w, pos, state, old) {
    if (w.states.typeOf(state) !== w.states.typeOf(old) && !w.getPiston(pos)) tryMove(w, pos, state)
  },
  onSyncedBlockEvent(w, pos, state, event, data) {
    const { states } = w
    const facing = facingOf(w, state)
    const powered = shouldExtend(w, pos, facing)
    const type = states.typeOf(state)
    const sticky = type.id === STICKY_PISTON
    const pistonType = sticky ? "sticky" : "normal"
    if (event === 0) {
      if (!powered) return "extend_unpowered"
      if (!move(w, pos, facing, true, pistonType)) return "push_failed"
      w.setBlockState(pos, states.with(state, "extended", "true"), NOTIFY_ALL | MOVED)
    } else if (event === 1 || event === 2) {
      if (powered) {
        w.setBlockState(pos, states.with(state, "extended", "true"), NOTIFY_LISTENERS)
        return "retract_powered"
      }
      const front = offset(pos, facing)
      w.finishPiston(front)
      const moving = states.ruleset.type(MOVING)!
      const replacement = states.intern(moving, { facing, type: pistonType })
      w.setBlockState(pos, replacement, NO_REDRAW | FORCE_STATE)
      const storedFacing = VALUES_ORDER[(data & 7) % VALUES_ORDER.length]!
      const pushed = states.intern(type, { facing: storedFacing, extended: "false" })
      w.addPiston(pos, { pushed, facing, extending: false, source: true })
      w.updateNeighborsAlways(pos, moving)
      w.updateShapes(pos, replacement, NOTIFY_LISTENERS, UPDATE_DEPTH)

      if (sticky) {
        const target = offset(pos, facing, 2)
        const pulled = w.getState(target)
        const pulledType = states.typeOf(pulled)
        const motion = w.getPiston(target)
        if (pulledType.id === MOVING && motion?.facing === facing && motion.extending) {
          w.finishPiston(target)
          return true
        }
        if (
          event === 1 &&
          pulled !== AIR &&
          isMovable(w, pulled, target, OPPOSITE[facing], false, facing) &&
          (states.get(pulled).material[MaterialField.pistonBehavior] === "NORMAL" ||
            isBase(pulledType.id))
        ) {
          move(w, pos, facing, false, pistonType)
          return true
        }
      }
      w.removeBlock(front, false)
    }
    return true
  },
}

function collisionSupport(material: Material, face: Dir): number {
  const bit = faceBit[face]
  return (
    (material[MaterialField.collisionFullFaces] & bit ? FaceSupport.full : 0) |
    (material[MaterialField.collisionCenterFaces] & bit ? FaceSupport.center : 0) |
    (material[MaterialField.collisionRigidFaces] & bit ? FaceSupport.rigid : 0)
  )
}

function isAttached(w: RuleWorld, head: StateId, back: StateId): boolean {
  const required = w.states.prop(head, "type") === "sticky" ? STICKY_PISTON : PISTON
  return (
    w.states.typeOf(back).id === required &&
    w.states.prop(back, "extended") === "true" &&
    facingOf(w, back) === facingOf(w, head)
  )
}

function headCanStay(w: RuleWorld, head: StateId, back: StateId): boolean {
  return (
    isAttached(w, head, back) ||
    (w.states.typeOf(back).id === MOVING && facingOf(w, back) === facingOf(w, head))
  )
}

const pistonHead: BlockTypeDef = {
  id: HEAD,
  behavior: {
    getStateForNeighborUpdate(w, pos, state, dir) {
      return dir === OPPOSITE[facingOf(w, state)] &&
        !headCanStay(w, state, w.getState(offset(pos, dir)))
        ? AIR
        : state
    },
    neighborUpdate(w, pos, state, source, sourcePos) {
      const back = offset(pos, OPPOSITE[facingOf(w, state)])
      if (headCanStay(w, state, w.getState(back))) w.updateNeighbor(back, source, sourcePos)
    },
    onStateReplaced(w, pos, state, next) {
      if (w.states.typeOf(next).id === HEAD) return
      const back = offset(pos, OPPOSITE[facingOf(w, state)])
      if (isAttached(w, state, w.getState(back))) w.breakBlock(back, UPDATE_DEPTH)
    },
  },
}

const movingPiston: BlockTypeDef = {
  id: MOVING,
  behavior: {
    checkCold: () => "moving piston without its block entity",
    onStateReplaced(w, pos, _state, next) {
      if (w.states.typeOf(next).id !== MOVING) w.finishPiston(pos)
    },
    sideShape(w, pos, _state, face) {
      const motion = w.getPiston(pos)
      if (!motion) return 0
      const { pushed, facing, extending, source, progress } = motion
      const { states } = w
      const payload = states.get(pushed)
      let support = 0
      if (!extending && source && isBase(payload.type.id)) {
        // The aligned head plate fills the missing quarter of the extended base.
        if (progress === 2 && facingOf(w, pushed) === facing) return FaceSupport.all
        const base = states.with(pushed, "extended", "true")
        support = collisionSupport(states.get(base).material, face)
      }

      const shift = extending ? progress - 2 : 2 - progress
      if (shift === 0) {
        if (source) {
          if (face === facing) return FaceSupport.all
          if ((facing === "up" || facing === "down") && face === OPPOSITE[facing]) {
            return support | FaceSupport.center
          }
          return support
        }
        return collisionSupport(payload.material, face)
      }
      if (source) {
        // A horizontal arm misses the bottom of CENTER's unrotated Y=0..10 column.
        if (
          (facing === "up" || facing === "down") &&
          (extending ? shift === -1 && face === OPPOSITE[facing] : face === facing)
        ) {
          return support | FaceSupport.center
        }
      } else if (
        Math.abs(shift) === 1 &&
        face === (shift < 0 ? OPPOSITE[facing] : facing) &&
        payload.material[MaterialField.collisionFullFaces] === 0b111111
      ) {
        return FaceSupport.all
      }
      return support
    },
  },
}

export const pistons: BlockTypeDef[] = [
  ...[PISTON, STICKY_PISTON].map((id) => ({
    id,
    behavior: baseBehavior,
  })),
  pistonHead,
  movingPiston,
]

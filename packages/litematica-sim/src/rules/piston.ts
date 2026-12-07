import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE, samePos } from "../world/geometry"
import { hashIterationOrder } from "../world/java"
import { FORCE_STATE, MOVED, NOTIFY_ALL, NOTIFY_LISTENERS, NO_REDRAW } from "../world/world"
import { emittedPower, VALUES_ORDER } from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type FaceShape,
  faceShape,
  type Material,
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
const PISTON_TYPES = ["normal", "sticky"] as const

const nonSolid: Material = {
  isAir: false,
  fullSquare: false,
  solidBlock: false,
  instrument: "harp",
}
const pistonMaterial: Material = { ...nonSolid, pistonBehavior: "block" }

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
  const y = pos[1]
  if (y < WORLD_MIN_Y || y >= WORLD_TOP_Y) return false
  if (state === AIR) return true
  if ((dir === "down" && y === WORLD_MIN_Y) || (dir === "up" && y === WORLD_TOP_Y - 1)) return false
  const type = w.states.typeOf(state)
  if (isBase(type.id)) return w.states.prop(state, "extended") === "false"
  switch (type.material.pistonBehavior) {
    case "block":
      return false
    case "destroy":
      return canBreak
    case "push_only":
      return dir === pistonDir
    default:
      return type.blockEntity === null
  }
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
      if (!this.extending || w.states.typeOf(state).material.pistonBehavior !== "destroy") {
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
      if (w.states.typeOf(state).material.pistonBehavior === "destroy") {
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
  const pushed = moved.map((p) => ({ pos: p, state: w.getState(p), occupied: false }))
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
  sideShape(w, _pos, state, face) {
    if (w.states.prop(state, "extended") === "false") return "full"
    return extendedBaseShape(facingOf(w, state), face)
  },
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
      if (!powered || !move(w, pos, facing, true, pistonType)) return false
      w.setBlockState(pos, states.with(state, "extended", "true"), NOTIFY_ALL | MOVED)
    } else if (event === 1 || event === 2) {
      if (powered) {
        w.setBlockState(pos, states.with(state, "extended", "true"), NOTIFY_LISTENERS)
        return false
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
          ((pulledType.material.pistonBehavior ?? "normal") === "normal" || isBase(pulledType.id))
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

const extendedBaseShape = (facing: Dir, face: Dir): FaceShape =>
  face === OPPOSITE[facing] ? "full" : face === facing ? "none" : "center"
const headShape = (facing: Dir, face: Dir): FaceShape =>
  face === facing ? "full" : face === OPPOSITE[facing] ? "center" : "none"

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
  properties: { facing: VALUES_ORDER, type: PISTON_TYPES, short: ["false", "true"] },
  material: pistonMaterial,
  behavior: {
    sideShape: (w, _pos, state, face) => headShape(facingOf(w, state), face),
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
  properties: { facing: VALUES_ORDER, type: PISTON_TYPES },
  material: pistonMaterial,
  behavior: {
    checkCold: () => "moving piston without its block entity",
    onStateReplaced(w, pos, _state, next) {
      if (w.states.typeOf(next).id !== MOVING) w.finishPiston(pos)
    },
    sideShape(w, pos, _state, face) {
      const motion = w.getPiston(pos)
      if (!motion) return "none"
      const { pushed, facing, extending, source, progress } = motion
      const payload = w.states.typeOf(pushed)
      let base: FaceShape = "none"
      if (!extending && source && isBase(payload.id)) {
        const baseFacing = facingOf(w, pushed)
        // The aligned head plate fills the missing quarter of the extended base.
        if (progress === 2 && baseFacing === facing) return "full"
        base = extendedBaseShape(baseFacing, face)
      }
      if (base === "full") return base

      const shift = extending ? progress - 2 : 2 - progress
      let movingFace: FaceShape = "none"
      if (shift === 0) {
        movingFace = source ? headShape(facing, face) : faceShape(w, pos, pushed, face, true)
      } else if (source) {
        // A horizontal arm misses the bottom of CENTER's unrotated Y=0..10 column.
        if (
          (facing === "up" || facing === "down") &&
          (extending ? shift === -1 && face === OPPOSITE[facing] : face === facing)
        ) {
          movingFace = "center"
        }
      } else if (
        Math.abs(shift) === 1 &&
        face === (shift < 0 ? OPPOSITE[facing] : facing) &&
        (payload.material.fullSquare || isBase(payload.id))
      ) {
        movingFace = "full"
      }
      return movingFace === "full" || base === "none" ? movingFace : base
    },
  },
}

export const pistons: BlockTypeDef[] = [
  ...[PISTON, STICKY_PISTON].map((id) => ({
    id,
    properties: { facing: VALUES_ORDER, extended: ["false", "true"] },
    material: pistonMaterial,
    behavior: baseBehavior,
  })),
  pistonHead,
  movingPiston,
  { id: SLIME, material: { ...nonSolid, fullSquare: true, solidBlock: true } },
  {
    id: HONEY,
    material: nonSolid,
    behavior: { sideShape: (_w, _pos, _state, face) => (face === "down" ? "center" : "none") },
  },
]

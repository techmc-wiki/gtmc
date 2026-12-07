import type { Dir, Pos, Priority } from "../wire"
import { offset, OPPOSITE } from "../world/geometry"
import { FORCE_STATE, NOTIFY_ALL, NOTIFY_LISTENERS } from "../world/world"
import {
  emittedPower,
  emitsPower,
  REDSTONE_BLOCK,
  REDSTONE_WIRE,
  strongPower,
  VALUES_ORDER,
} from "./redstone"
import {
  AIR,
  type BlockBehavior,
  type BlockTypeDef,
  type Material,
  type RuleWorld,
  type StateId,
} from "./registry"

/** `TickPriority`. */
const EXTREMELY_HIGH: Priority = -3
const VERY_HIGH: Priority = -2
const HIGH: Priority = -1
const NORMAL: Priority = 0

export const THIN: Material = {
  isAir: false,
  fullSquare: false,
  solidBlock: false,
  instrument: "harp",
}
const HORIZONTAL_FACING = ["north", "south", "west", "east"]
const BOOL = ["true", "false"]
const CLOCKWISE: Record<string, Dir> = {
  north: "east",
  east: "south",
  south: "west",
  west: "north",
}
const COUNTER_CLOCKWISE: Record<string, Dir> = {
  north: "west",
  west: "south",
  south: "east",
  east: "north",
}

export const REPEATER = "minecraft:repeater"
export const OBSERVER = "minecraft:observer"
const COMPARATOR = "minecraft:comparator"

const is = (w: RuleWorld, state: StateId, prop: string) => w.states.prop(state, prop) === "true"
const facingOf = (w: RuleWorld, state: StateId) => w.states.prop(state, "facing") as Dir
const typeId = (w: RuleWorld, state: StateId) => w.states.typeOf(state).id
const isGate = (w: RuleWorld, state: StateId) => {
  const id = typeId(w, state)
  return id === REPEATER || id === COMPARATOR
}

/**
 * `Block#hasTopRim`. Every supported material with a full top face also has a rigid rim, and
 * the virtual floor has both, so the full-square query answers it.
 */
const hasTopRim = (w: RuleWorld, pos: Pos) => w.isSideSolidFullSquare(pos, "up")

/** `AbstractRedstoneGateBlock#getPower`: rear input, topped up by a wire's own level. */
function rearPower(w: RuleWorld, pos: Pos, state: StateId): number {
  const dir = facingOf(w, state)
  const input = offset(pos, dir)
  const power = emittedPower(w, input, dir)
  if (power >= 15) return power
  const inputState = w.getState(input)
  return Math.max(
    power,
    typeId(w, inputState) === REDSTONE_WIRE ? Number(w.states.prop(inputState, "power")) : 0,
  )
}

/** `RedstoneView#getEmittedRedstonePower(pos, direction, onlyFromGate)`: the side-input query. */
function sidePower(w: RuleWorld, pos: Pos, dir: Dir, onlyFromGate: boolean): number {
  const state = w.getState(pos)
  if (onlyFromGate) return isGate(w, state) ? strongPower(w, pos, dir) : 0
  const id = typeId(w, state)
  if (id === REDSTONE_BLOCK) return 15
  if (id === REDSTONE_WIRE) return Number(w.states.prop(state, "power"))
  return emitsPower(w, pos) ? strongPower(w, pos, dir) : 0
}

function maxSideInput(w: RuleWorld, pos: Pos, state: StateId, onlyFromGate: boolean): number {
  const facing = facingOf(w, state)
  const cw = CLOCKWISE[facing]!
  const ccw = COUNTER_CLOCKWISE[facing]!
  return Math.max(
    sidePower(w, offset(pos, cw), cw, onlyFromGate),
    sidePower(w, offset(pos, ccw), ccw, onlyFromGate),
  )
}

/** `AbstractRedstoneGateBlock#isTargetNotAligned`. */
function isTargetNotAligned(w: RuleWorld, pos: Pos, state: StateId): boolean {
  const dir = OPPOSITE[facingOf(w, state)]
  const target = w.getState(offset(pos, dir))
  return isGate(w, target) && facingOf(w, target) !== dir
}

/** `updateTarget`: one update to the output cell, then five around it, never back at the gate. */
function updateTarget(w: RuleWorld, pos: Pos, state: StateId) {
  const facing = facingOf(w, state)
  const out = offset(pos, OPPOSITE[facing])
  const type = w.states.typeOf(state)
  w.updateNeighbor(out, type, pos)
  w.updateNeighborsExcept(out, type, facing)
}

interface GateParts {
  outputLevel(w: RuleWorld, pos: Pos): number
  updatePowered(w: RuleWorld, pos: Pos, state: StateId): void
}

/** Shared `AbstractRedstoneGateBlock` callbacks. */
function gateBehavior(parts: GateParts): BlockBehavior {
  return {
    emitsPower: () => true,
    weakPower: (w, pos, state, dir) =>
      is(w, state, "powered") && facingOf(w, state) === dir ? parts.outputLevel(w, pos) : 0,
    strongPower: (w, pos, state, dir) =>
      is(w, state, "powered") && facingOf(w, state) === dir ? parts.outputLevel(w, pos) : 0,
    neighborUpdate(w, pos, state) {
      if (hasTopRim(w, offset(pos, "down"))) {
        parts.updatePowered(w, pos, state)
        return
      }
      const type = w.states.typeOf(state)
      w.removeBlock(pos, false)
      for (const dir of VALUES_ORDER) w.updateNeighborsAlways(offset(pos, dir), type)
    },
    onBlockAdded: (w, pos, state) => updateTarget(w, pos, state),
    onStateReplaced(w, pos, state, newState, moved) {
      if (!moved && w.states.typeOf(newState) !== w.states.typeOf(state)) {
        updateTarget(w, pos, state)
      }
    },
  }
}

// ---- repeater ----

const repeaterDelay = (w: RuleWorld, state: StateId) => Number(w.states.prop(state, "delay")) * 2
const repeaterLocked = (w: RuleWorld, pos: Pos, state: StateId) =>
  maxSideInput(w, pos, state, true) > 0
const repeaterHasPower = (w: RuleWorld, pos: Pos, state: StateId) => rearPower(w, pos, state) > 0

const repeaterBehavior: BlockBehavior = {
  ...gateBehavior({
    outputLevel: () => 15,
    updatePowered(w, pos, state) {
      if (repeaterLocked(w, pos, state)) return
      const powered = is(w, state, "powered")
      if (powered === repeaterHasPower(w, pos, state) || w.isTicking(pos, w.states.typeOf(state))) {
        return
      }
      const priority = isTargetNotAligned(w, pos, state)
        ? EXTREMELY_HIGH
        : powered
          ? VERY_HIGH
          : HIGH
      w.scheduleBlockTick(pos, w.states.typeOf(state), repeaterDelay(w, state), priority)
    },
  }),
  checkCold(w, pos, state) {
    if (!hasTopRim(w, offset(pos, "down"))) return "repeater has no support"
    const locked = repeaterLocked(w, pos, state)
    if (is(w, state, "locked") !== locked) return "repeater lock does not match its side inputs"
    if (!locked && is(w, state, "powered") !== repeaterHasPower(w, pos, state)) {
      return "repeater output does not match its input"
    }
    return null
  },
  // An unlocked repeater that turns on always turns on, even if its input is already gone.
  scheduledTick(w, pos, state) {
    if (repeaterLocked(w, pos, state)) return
    const powered = is(w, state, "powered")
    const hasPower = repeaterHasPower(w, pos, state)
    if (powered && !hasPower) {
      w.setBlockState(pos, w.states.with(state, "powered", "false"), NOTIFY_LISTENERS)
    } else if (!powered) {
      w.setBlockState(pos, w.states.with(state, "powered", "true"), NOTIFY_LISTENERS)
      if (!hasPower) {
        w.scheduleBlockTick(pos, w.states.typeOf(state), repeaterDelay(w, state), VERY_HIGH)
      }
    }
  },
  getStateForNeighborUpdate(w, pos, state, direction) {
    const facing = facingOf(w, state)
    const sameAxis = direction === facing || direction === OPPOSITE[facing]
    return sameAxis ? state : w.states.with(state, "locked", String(repeaterLocked(w, pos, state)))
  },
}

// ---- comparator ----

/** `ComparatorBlock#getPower`: an analog source behind the gate, or one block further through a conductor. */
function comparatorInput(w: RuleWorld, pos: Pos, state: StateId): number {
  let power = rearPower(w, pos, state)
  const dir = facingOf(w, state)
  const behind = offset(pos, dir)
  const behindState = w.getState(behind)
  const output = w.states.typeOf(behindState).behavior.comparatorOutput
  if (output) return output(w, behind, behindState)
  if (power < 15 && w.states.typeOf(behindState).material.solidBlock) {
    const further = offset(behind, dir)
    const furtherState = w.getState(further)
    const furtherOutput = w.states.typeOf(furtherState).behavior.comparatorOutput
    // Item frames are entities, which this engine never has.
    if (furtherOutput) power = furtherOutput(w, further, furtherState)
  }
  return power
}

const subtracts = (w: RuleWorld, state: StateId) => w.states.prop(state, "mode") === "subtract"

function comparatorSignal(w: RuleWorld, pos: Pos, state: StateId): number {
  const input = comparatorInput(w, pos, state)
  if (input === 0) return 0
  const side = maxSideInput(w, pos, state, false)
  if (side > input) return 0
  return subtracts(w, state) ? input - side : input
}

function comparatorHasPower(w: RuleWorld, pos: Pos, state: StateId): boolean {
  const input = comparatorInput(w, pos, state)
  if (input === 0) return false
  const side = maxSideInput(w, pos, state, false)
  return input > side || (input === side && !subtracts(w, state))
}

const comparatorBehavior: BlockBehavior = {
  ...gateBehavior({
    outputLevel: (w, pos) => w.getComparatorOutput(pos),
    updatePowered(w, pos, state) {
      const type = w.states.typeOf(state)
      if (w.isTicking(pos, type)) return
      const signal = comparatorSignal(w, pos, state)
      if (
        signal !== w.getComparatorOutput(pos) ||
        is(w, state, "powered") !== comparatorHasPower(w, pos, state)
      ) {
        w.scheduleBlockTick(pos, type, 2, isTargetNotAligned(w, pos, state) ? HIGH : NORMAL)
      }
    },
  }),
  checkCold(w, pos, state) {
    if (!hasTopRim(w, offset(pos, "down"))) return "comparator has no support"
    if (w.getComparatorOutput(pos) !== comparatorSignal(w, pos, state)) {
      return "comparator OutputSignal does not match its inputs"
    }
    return is(w, state, "powered") === comparatorHasPower(w, pos, state)
      ? null
      : "comparator output does not match its inputs"
  },
  // `ComparatorBlock#update`: store the signal first, then fix POWERED, then notify the output.
  scheduledTick(w, pos, state) {
    const signal = comparatorSignal(w, pos, state)
    const previous = w.getComparatorOutput(pos)
    w.setComparatorOutput(pos, signal)
    if (previous === signal && subtracts(w, state)) return
    const hasPower = comparatorHasPower(w, pos, state)
    const powered = is(w, state, "powered")
    if (powered && !hasPower) {
      w.setBlockState(pos, w.states.with(state, "powered", "false"), NOTIFY_LISTENERS)
    } else if (!powered && hasPower) {
      w.setBlockState(pos, w.states.with(state, "powered", "true"), NOTIFY_LISTENERS)
    }
    updateTarget(w, pos, state)
  },
}

// ---- observer ----

/** `ObserverBlock#updateNeighbors`: the same directed shape as a gate's output. */
function observerNotify(w: RuleWorld, pos: Pos, state: StateId) {
  const facing = facingOf(w, state)
  const out = offset(pos, OPPOSITE[facing])
  const type = w.states.typeOf(state)
  w.updateNeighbor(out, type, pos)
  w.updateNeighborsExcept(out, type, facing)
}

const observerBehavior: BlockBehavior = {
  checkCold: (w, _pos, state) =>
    is(w, state, "powered") ? "powered observer has an unknown pending tick" : null,
  emitsPower: () => true,
  weakPower: (w, _pos, state, dir) =>
    is(w, state, "powered") && facingOf(w, state) === dir ? 15 : 0,
  strongPower: (w, _pos, state, dir) =>
    is(w, state, "powered") && facingOf(w, state) === dir ? 15 : 0,
  getStateForNeighborUpdate(w, pos, state, direction) {
    const type = w.states.typeOf(state)
    if (facingOf(w, state) === direction && !is(w, state, "powered") && !w.isQueued(pos, type)) {
      w.scheduleBlockTick(pos, type, 2)
    }
    return state
  },
  scheduledTick(w, pos, state) {
    if (is(w, state, "powered")) {
      w.setBlockState(pos, w.states.with(state, "powered", "false"), NOTIFY_LISTENERS)
    } else {
      w.setBlockState(pos, w.states.with(state, "powered", "true"), NOTIFY_LISTENERS)
      w.scheduleBlockTick(pos, w.states.typeOf(state), 2)
    }
    observerNotify(w, pos, state)
  },
  onBlockAdded(w, pos, state, oldState) {
    const type = w.states.typeOf(state)
    if (w.states.typeOf(oldState) === type || !is(w, state, "powered") || w.isQueued(pos, type)) {
      return
    }
    const off = w.states.with(state, "powered", "false")
    w.setBlockState(pos, off, NOTIFY_LISTENERS | FORCE_STATE)
    observerNotify(w, pos, off)
  },
  onStateReplaced(w, pos, state, newState) {
    const type = w.states.typeOf(state)
    if (w.states.typeOf(newState) === type || !is(w, state, "powered")) return
    if (w.isQueued(pos, type)) observerNotify(w, pos, w.states.with(state, "powered", "false"))
  },
}

// ---- redstone torches ----

interface TorchShape {
  /** Where the torch reads its input from, and the query direction. */
  input(w: RuleWorld, pos: Pos, state: StateId): [Pos, Dir]
  canStay(w: RuleWorld, pos: Pos, state: StateId): boolean
  /** The side the torch does not power weakly. */
  unpowered(w: RuleWorld, state: StateId): Dir
  /** The neighbor direction whose PP can take away the support. */
  supportSide(w: RuleWorld, state: StateId): Dir
}

const lit = (w: RuleWorld, state: StateId) => is(w, state, "lit")
const notifyAround = (w: RuleWorld, pos: Pos, state: StateId) => {
  for (const dir of VALUES_ORDER) {
    w.updateNeighborsAlways(offset(pos, dir), w.states.typeOf(state))
  }
}

function torchBehavior(shape: TorchShape): BlockBehavior {
  const shouldUnpower = (w: RuleWorld, pos: Pos, state: StateId) => {
    const [input, dir] = shape.input(w, pos, state)
    return emittedPower(w, input, dir) > 0
  }
  const weak = (w: RuleWorld, state: StateId, dir: Dir) =>
    lit(w, state) && shape.unpowered(w, state) !== dir ? 15 : 0
  return {
    checkCold(w, pos, state) {
      if (!shape.canStay(w, pos, state)) return "torch has no support"
      return lit(w, state) === !shouldUnpower(w, pos, state)
        ? null
        : "torch state does not match its input"
    },
    emitsPower: () => true,
    weakPower: (w, _pos, state, dir) => weak(w, state, dir),
    strongPower: (w, _pos, state, dir) => (dir === "down" ? weak(w, state, dir) : 0),
    onBlockAdded: (w, pos, state) => notifyAround(w, pos, state),
    // Fires for same-type LIT changes too, not only on removal.
    onStateReplaced(w, pos, state, _newState, moved) {
      if (!moved) notifyAround(w, pos, state)
    },
    neighborUpdate(w, pos, state) {
      const type = w.states.typeOf(state)
      if (lit(w, state) === shouldUnpower(w, pos, state) && !w.isTicking(pos, type)) {
        w.scheduleBlockTick(pos, type, 2)
      }
    },
    scheduledTick(w, pos, state) {
      const unpower = shouldUnpower(w, pos, state)
      w.pruneBurnouts()
      if (lit(w, state)) {
        if (!unpower) return
        w.setBlockState(pos, w.states.with(state, "lit", "false"), NOTIFY_ALL)
        if (w.isBurnedOut(pos, true)) {
          w.logBurnout(pos)
          w.scheduleBlockTick(pos, w.states.typeOf(w.getState(pos)), 160)
        }
      } else if (!unpower && !w.isBurnedOut(pos, false)) {
        w.setBlockState(pos, w.states.with(state, "lit", "true"), NOTIFY_ALL)
      }
    },
    getStateForNeighborUpdate: (w, pos, state, direction) =>
      direction === shape.supportSide(w, state) && !shape.canStay(w, pos, state) ? AIR : state,
  }
}

/** `TorchBlock#canPlaceAt` asks for a small center square on top; full faces always have one. */
const floorTorch: TorchShape = {
  input: (_w, pos) => [offset(pos, "down"), "down"],
  canStay: (w, pos) => w.isSideSolidFullSquare(offset(pos, "down"), "up"),
  unpowered: () => "up",
  supportSide: () => "down",
}

const wallTorch: TorchShape = {
  input(w, pos, state) {
    const dir = OPPOSITE[facingOf(w, state)]
    return [offset(pos, dir), dir]
  },
  canStay(w, pos, state) {
    const facing = facingOf(w, state)
    return w.isSideSolidFullSquare(offset(pos, OPPOSITE[facing]), facing)
  },
  unpowered: (w, state) => facingOf(w, state),
  supportSide: (w, state) => OPPOSITE[facingOf(w, state)],
}

export const gates: BlockTypeDef[] = [
  {
    id: REPEATER,
    properties: {
      facing: HORIZONTAL_FACING,
      delay: ["1", "2", "3", "4"],
      locked: BOOL,
      powered: BOOL,
    },
    material: THIN,
    behavior: repeaterBehavior,
  },
  {
    id: COMPARATOR,
    properties: { facing: HORIZONTAL_FACING, mode: ["compare", "subtract"], powered: BOOL },
    material: THIN,
    behavior: comparatorBehavior,
    blockEntity: "comparator",
  },
  {
    id: OBSERVER,
    properties: { facing: [...HORIZONTAL_FACING, "up", "down"], powered: BOOL },
    material: { isAir: false, fullSquare: true, solidBlock: false, instrument: "basedrum" },
    behavior: observerBehavior,
  },
  {
    id: "minecraft:redstone_torch",
    properties: { lit: BOOL },
    material: THIN,
    behavior: torchBehavior(floorTorch),
  },
  {
    id: "minecraft:redstone_wall_torch",
    properties: { facing: HORIZONTAL_FACING, lit: BOOL },
    material: THIN,
    behavior: torchBehavior(wallTorch),
  },
]

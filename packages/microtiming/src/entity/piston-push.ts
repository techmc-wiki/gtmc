import { MaterialField } from "../rules/materials"
import type { PistonMotion, RuleWorld } from "../rules/registry"
import type { Dir, Pos } from "../wire"
import { offset, OFFSET, OPPOSITE } from "../world/geometry"
import { isNoClip } from "./item"
import { boxOf, move } from "./move"
import type { Box, EntityState, Vec3 } from "./types"

const MOVING_ENTITIES = ["item", "minecart", "hopper_minecart", "tnt", "falling_block"] as const
const AXES = [0, 1, 2] as const
const FAR = [3, 4, 5] as const
const CUBE: Box = [0, 0, 0, 1, 1, 1]
const EMPTY: readonly Box[] = []
type Axis = (typeof AXES)[number]

let pushingDirection: Dir | null = null

function movementDirection(motion: Readonly<PistonMotion>): Dir {
  return motion.extending ? motion.facing : OPPOSITE[motion.facing]
}

function amountExtended(motion: Readonly<PistonMotion>): number {
  return Math.fround(motion.extending ? motion.progress / 2 - 1 : 1 - motion.progress / 2)
}

function axisOf([x, y]: Vec3): Axis {
  return x !== 0 ? 0 : y !== 0 ? 1 : 2
}

function shift([a, b, c, d, e, f]: Box, [x, y, z]: Vec3): Box {
  return [a + x, b + y, c + z, d + x, e + y, f + z]
}

function collides(a: Box, b: Box): boolean {
  return a[0] < b[3] && a[3] > b[0] && a[1] < b[4] && a[4] > b[1] && a[2] < b[5] && a[5] > b[2]
}

function bounds(boxes: readonly Box[]): Box {
  let x = Infinity
  let y = Infinity
  let z = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (const [a, b, c, d, e, f] of boxes) {
    x = Math.min(x, a)
    y = Math.min(y, b)
    z = Math.min(z, c)
    maxX = Math.max(maxX, d)
    maxY = Math.max(maxY, e)
    maxZ = Math.max(maxZ, f)
  }
  return [x, y, z, maxX, maxY, maxZ]
}

function headBoxes(w: RuleWorld, facing: string, short: boolean): readonly Box[] {
  const state = w.states.parse(`minecraft:piston_head[facing=${facing},short=${short},type=normal]`)
  return w.states.get(state).material[MaterialField.collision]
}

function stretched(box: Box, axis: Axis, delta: number, sweepOnly: boolean): Box {
  const result: [number, number, number, number, number, number] = [...box]
  if (delta > 0) {
    if (sweepOnly) result[axis] = box[FAR[axis]]
    result[FAR[axis]] += delta
  } else {
    if (sweepOnly) result[FAR[axis]] = box[axis]
    result[axis] += delta
  }
  return result
}

function moveInDirection(
  w: RuleWorld,
  entity: EntityState,
  pistonDirection: Dir,
  [x, y, z]: Vec3,
  distance: number,
): void {
  pushingDirection = pistonDirection
  movePiston(w, entity, [x * distance, y * distance, z * distance])
  pushingDirection = null
}

function cuboidResolution(min: number, max: number): number {
  if (min < -1e-7 || max > 1.0000001) return 0
  for (let steps = 1; steps <= 8; steps *= 2) {
    if (
      Math.abs(min * steps - Math.round(min * steps)) < 1e-7 * steps &&
      Math.abs(max * steps - Math.round(max * steps)) < 1e-7 * steps
    ) {
      return steps
    }
  }
  return 0
}

function sortedPlanes(planes: ReadonlySet<number>): Float64Array {
  // oxlint-disable-next-line unicorn/no-array-sort -- the typed array is unshared.
  return Float64Array.from(planes).sort()
}

function gridBoxes(boxes: readonly Box[], coalesce: boolean): Box[] {
  const planes = [new Set<number>(), new Set<number>(), new Set<number>()] as const
  for (const box of boxes) {
    for (const axis of AXES) {
      planes[axis].add(box[axis])
      planes[axis].add(box[FAR[axis]])
    }
    if (!coalesce) {
      // VoxelShape.simplify reconstructs each merged box via VoxelShapes.cuboid.
      const sx = cuboidResolution(box[0], box[3])
      const sy = cuboidResolution(box[1], box[4])
      const sz = cuboidResolution(box[2], box[5])
      if (sx && sy && sz) {
        for (const [axis, n] of [
          [0, sx],
          [1, sy],
          [2, sz],
        ] as const) {
          for (let i = 0; i <= n; i++) planes[axis].add(i / n)
        }
      }
    }
  }
  const xs = sortedPlanes(planes[0])
  const ys = sortedPlanes(planes[1])
  const zs = sortedPlanes(planes[2])
  const nx = xs.length - 1
  const ny = ys.length - 1
  const nz = zs.length - 1
  const voxels = new Uint8Array(nx * ny * nz)
  const index = (x: number, y: number, z: number) => (y * nx + x) * nz + z
  for (const [a, b, c, d, e, f] of boxes) {
    const minX = xs.indexOf(a)
    const minY = ys.indexOf(b)
    const minZ = zs.indexOf(c)
    const maxX = xs.indexOf(d)
    const maxY = ys.indexOf(e)
    const maxZ = zs.indexOf(f)
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) voxels.fill(1, index(x, y, minZ), index(x, y, maxZ))
    }
  }
  const out: Box[] = []
  for (const [y, minY] of ys.entries()) {
    if (y === ny) break
    for (const [x, minX] of xs.entries()) {
      if (x === nx) break
      for (const [z, minZ] of zs.entries()) {
        if (z === nz) break
        if (!voxels[index(x, y, z)]) continue
        let ex = x + 1
        let ey = y + 1
        let ez = z + 1
        if (coalesce) {
          // BitSetVoxelSet.forEachBox grows the Z run, then X, then Y.
          while (ez < nz && voxels[index(x, y, ez)]) ez++
          const full = (fromX: number, toX: number, row: number) => {
            for (let column = fromX; column < toX; column++) {
              for (let i = z; i < ez; i++) if (!voxels[index(column, row, i)]) return false
            }
            return true
          }
          while (ex < nx && full(ex, ex + 1, y)) ex++
          while (ey < ny && full(x, ex, ey)) ey++
          for (let j = y; j < ey; j++) {
            for (let i = x; i < ex; i++) voxels.fill(0, index(i, j, z), index(i, j, ez))
          }
        }
        // A marked cell and every grown run have their upper planes on the grid.
        out.push([minX, minY, minZ, xs[ex]!, ys[ey]!, zs[ez]!])
      }
    }
  }
  return out
}

export function pistonCollisionBoxes(
  w: RuleWorld,
  pos: Pos,
  motion: Readonly<PistonMotion>,
): readonly Box[] {
  const { states } = w
  const { pushed, facing, extending, source, progress } = motion
  const payload = states.get(pushed)
  const base =
    !extending &&
    source &&
    (payload.type.id === "minecraft:piston" || payload.type.id === "minecraft:sticky_piston")
      ? states.get(states.with(pushed, "extended", "true")).material[MaterialField.collision]
      : EMPTY
  if (progress < 2 && pushingDirection === movementDirection(motion)) {
    return base.length === 0 ? base : base.map((box) => shift(box, pos))
  }

  const nearlyFinished = Math.fround(1 - progress / 2) < Math.fround(0.25)
  const head = source
    ? headBoxes(w, facing, extending !== nearlyFinished)
    : payload.material[MaterialField.collision]
  const displacement = offset([0, 0, 0], facing, amountExtended(motion))
  if (base.length === 0 && head.length === 0) return EMPTY
  // VoxelShapes.union simplifies its result even when one side is empty.
  const union = gridBoxes([...base, ...head.map((box) => shift(box, displacement))], true)
  return gridBoxes(union, false).map((box) => shift(box, pos))
}

export function pushPistonEntities(
  w: RuleWorld,
  pos: Pos,
  motion: Readonly<PistonMotion>,
  nextProgress: 1 | 2,
): void {
  const { pushed, extending, source, progress } = motion
  const direction = movementDirection(motion)
  const vector = OFFSET[direction]
  const axis = axisOf(vector)
  const distance = Math.fround(nextProgress / 2 - progress / 2)
  const delta = distance * vector[axis]
  const origin = offset(pos, motion.facing, amountExtended(motion))
  const { props, type, material } = w.states.get(pushed)
  const payload = material[MaterialField.collision]
  const boxes =
    !extending &&
    source &&
    (type.id === "minecraft:piston" || type.id === "minecraft:sticky_piston")
      ? headBoxes(w, props.facing, progress / 2 > Math.fround(0.25))
      : payload
  if (boxes.length === 0) return

  const outline = bounds(boxes)
  const nearby = w.entitiesInBox(
    stretched(shift(outline, origin), axis, delta, false),
    MOVING_ENTITIES,
  )
  if (nearby.length !== 0) {
    const pushBoxes = boxes.length === 1 ? boxes : gridBoxes(boxes, true)
    const swept = pushBoxes.map((box) => stretched(shift(box, origin), axis, delta, true))
    const baseBox = !extending && source ? shift(CUBE, pos) : null
    const far = FAR[axis]
    for (const entity of nearby) {
      if (entity.kind === "obstacle") continue
      if (type.id === "minecraft:slime_block") {
        const [x, y, z] = entity.vel
        entity.vel = [
          axis === 0 ? vector[0] : x,
          axis === 1 ? vector[1] : y,
          axis === 2 ? vector[2] : z,
        ]
      }
      const entityBox = boxOf(entity)
      let penetration = 0
      for (const box of swept) {
        if (!collides(box, entityBox)) continue
        penetration = Math.max(
          penetration,
          delta > 0 ? box[far] - entityBox[axis] : entityBox[far] - box[axis],
        )
        if (penetration >= distance) break
      }
      if (penetration <= 0) continue
      moveInDirection(w, entity, direction, vector, Math.min(penetration, distance) + 0.01)
      if (baseBox) {
        const after = boxOf(entity)
        if (!collides(after, baseBox)) continue
        const overlap = delta > 0 ? after[far] - baseBox[axis] : baseBox[far] - after[axis]
        const clipped =
          delta > 0
            ? Math.min(after[far], baseBox[far]) - baseBox[axis]
            : baseBox[far] - Math.max(after[axis], baseBox[axis])
        if (Math.abs(overlap + 0.01 - (clipped + 0.01)) < 0.01) {
          moveInDirection(
            w,
            entity,
            direction,
            OFFSET[OPPOSITE[direction]],
            Math.min(overlap + 0.01, distance) + 0.01,
          )
        }
      }
    }
  }

  if (type.id === "minecraft:honey_block" && axis !== 1) {
    const riderBox = shift([0, outline[4], 0, 1, 1.5000010000000001, 1], origin)
    for (const entity of w.entitiesInBox(riderBox, MOVING_ENTITIES)) {
      if (entity.kind === "obstacle" || !entity.onGround) continue
      const [x, , z] = entity.pos
      const support = entity.supportingBlock
      if (
        (support !== null &&
          support[0] === pos[0] &&
          support[1] === pos[1] &&
          support[2] === pos[2]) ||
        (x >= riderBox[0] && x <= riderBox[3] && z >= riderBox[2] && z <= riderBox[5])
      ) {
        moveInDirection(w, entity, direction, vector, distance)
      }
    }
  }
}

const pistonMovement = new WeakMap<EntityState, { tick: number; delta: [number, number, number] }>()

export function movePiston(w: RuleWorld, entity: EntityState, movement: Vec3): void {
  if (entity.kind === "obstacle") return
  const [x, y, z] = movement
  // `Entity.move` checks noClip before the piston adjustment; items keep it from their own tick.
  if (isNoClip(entity)) {
    entity.pos = [entity.pos[0] + x, entity.pos[1] + y, entity.pos[2] + z]
    w.updateEntitySection(entity)
    return
  }
  if (x * x + y * y + z * z <= 1e-7) {
    if (x !== 0 || y !== 0 || z !== 0) move(w, entity, movement)
    return
  }

  const tick = w.getTime()
  let state = pistonMovement.get(entity)
  if (!state) {
    state = { tick, delta: [0, 0, 0] }
    pistonMovement.set(entity, state)
  } else if (state.tick !== tick) {
    state.tick = tick
    state.delta.fill(0)
  }
  const axis = axisOf(movement)
  const previous = state.delta[axis]
  const next = Math.max(-0.51, Math.min(0.51, previous + movement[axis]))
  state.delta[axis] = next
  const distance = next - previous
  if (Math.abs(distance) <= Math.fround(1e-5)) return
  move(w, entity, axis === 0 ? [distance, 0, 0] : axis === 1 ? [0, distance, 0] : [0, 0, distance])
}

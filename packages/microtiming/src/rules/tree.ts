import { SimError } from "../errors"
import type { Dir, Pos } from "../wire"
import { offset, OFFSET, OPPOSITE, samePos } from "../world/geometry"
import { JavaHashSet } from "../world/java"
import { FORCE_STATE, NO_REDRAW, NOTIFY_ALL, NOTIFY_LISTENERS } from "../world/world"
import { blockTags } from "./materials"
import { HORIZONTAL, VALUES_ORDER } from "./redstone"
import { AIR, type JavaRandom, type RuleWorld, WORLD_MIN_Y, WORLD_TOP_Y } from "./registry"
import type { TreeSpecies } from "./sapling"

const TREE_FLAGS = NOTIFY_ALL | FORCE_STATE
const FACE_SCANS = [
  [0, 1, 2, "north", "south"],
  [2, 0, 1, "down", "up"],
  [1, 2, 0, "west", "east"],
] as const
const TRUNK_HEIGHTS = {
  oak: [4, 3, 1],
  birch: [5, 3, 1],
  spruce: [5, 3, 2],
  jungle: [4, 9, 1],
  acacia: [5, 3, 3],
  fancy: [3, 12, 1],
} as const

function canReplace(w: RuleWorld, pos: Pos, allowLogs = false): boolean {
  const state = w.getState(pos)
  if (state === AIR) return true
  const id = w.states.typeOf(state).id
  return blockTags.replaceableByTrees.has(id) || (allowLogs && blockTags.logs.has(id))
}

function clearance(
  w: RuleWorld,
  [x, y, z]: Pos,
  height: number,
  lowerLayers: number,
  upperRadius: number,
): number {
  for (let dy = 0; dy <= height + 1; dy++) {
    const radius = dy < lowerLayers ? 0 : upperRadius
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (!canReplace(w, [x + dx, y + dy, z + dz], true)) return dy - 2
      }
    }
  }
  return height
}

/** Large oak lines round each float operation, not just the final coordinate. */
function* branchLine([x, y, z]: Pos, to: Pos): IterableIterator<Pos> {
  const dx = to[0] - x
  const dy = to[1] - y
  const dz = to[2] - z
  const length = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz))
  const f = Math.fround(dx / length)
  const g = Math.fround(dy / length)
  const h = Math.fround(dz / length)
  for (let i = 0; i <= length; i++) {
    yield [
      x + Math.floor(Math.fround(0.5 + Math.fround(i * f))),
      y + Math.floor(Math.fround(0.5 + Math.fround(i * g))),
      z + Math.floor(Math.fround(0.5 + Math.fround(i * h))),
    ]
  }
}

function clearLine(w: RuleWorld, from: Pos, to: Pos): boolean {
  if (samePos(from, to)) return true
  for (const pos of branchLine(from, to)) if (!canReplace(w, pos, true)) return false
  return true
}

function fancyTrunk(
  w: RuleWorld,
  rng: JavaRandom,
  base: Pos,
  height: number,
  putLog: (pos: Pos, axis: "x" | "y" | "z") => void,
): Pos[] {
  const [x, y, z] = base
  const extended = height + 2
  const top = offset(base, "up", Math.floor(extended * 0.618))
  const crown = extended - 5
  const branches: { center: Pos; startY: number }[] = [
    { center: offset(base, "up", crown), startY: top[1] },
  ]
  const half = extended / 2
  const minBranchLayer = Math.fround(extended * Math.fround(0.3))
  for (let layer = crown; layer >= minBranchLayer; layer--) {
    const delta = half - layer
    const radius = Math.fround(Math.sqrt(half * half - delta * delta)) * 0.5
    const reach = radius * (rng.nextFloat() + 0.328)
    const angle = rng.nextFloat() * 2 * Math.PI
    const dx = Math.floor(reach * Math.sin(angle) + 0.5)
    const dz = Math.floor(reach * Math.cos(angle) + 0.5)
    const center: Pos = [x + dx, y + layer - 1, z + dz]
    if (!clearLine(w, center, offset(center, "up", 5))) continue
    const attachment = center[1] - Math.sqrt(dx * dx + dz * dz) * 0.381
    const startY = attachment > top[1] ? top[1] : Math.trunc(attachment)
    if (clearLine(w, [x, startY, z], center)) branches.push({ center, startY })
  }

  for (const pos of branchLine(base, top)) putLog(pos, "y")
  const nodes: Pos[] = []
  for (const { center, startY } of branches) {
    if (startY - y < extended * 0.2) continue
    const start: Pos = [x, startY, z]
    if (!samePos(start, center)) {
      for (const pos of branchLine(start, center)) {
        const dx = Math.abs(pos[0] - x)
        const dz = Math.abs(pos[2] - z)
        putLog(pos, dx === 0 && dz === 0 ? "y" : dx >= dz ? "x" : "z")
      }
    }
    nodes.push(center)
  }
  return nodes
}

function forkingTrunk(
  rng: JavaRandom,
  [x, y, z]: Pos,
  height: number,
  putLog: (pos: Pos, axis: "y") => boolean,
): [center: Pos, foliageRadius: number][] {
  const nodes: [Pos, number][] = []
  const direction = HORIZONTAL[rng.nextInt(HORIZONTAL.length)]
  const [dx, , dz] = OFFSET[direction]
  const bend = height - rng.nextInt(4) - 1
  let reach = 3 - rng.nextInt(3)
  let bx = x
  let bz = z
  let crownY: number | undefined
  for (let dy = 0; dy < height; dy++) {
    if (dy >= bend && reach > 0) {
      bx += dx
      bz += dz
      reach--
    }
    if (putLog([bx, y + dy, bz], "y")) crownY = y + dy + 1
  }
  if (crownY !== undefined) nodes.push([[bx, crownY, bz], 1])

  const branch = HORIZONTAL[rng.nextInt(HORIZONTAL.length)]
  if (branch !== direction) {
    const [branchX, , branchZ] = OFFSET[branch]
    const start = bend - rng.nextInt(2) - 1
    const length = 1 + rng.nextInt(3)
    bx = x
    bz = z
    crownY = undefined
    for (let dy = start; dy < height && dy < start + length; dy++) {
      if (dy < 1) continue
      bx += branchX
      bz += branchZ
      if (putLog([bx, y + dy, bz], "y")) crownY = y + dy + 1
    }
    if (crownY !== undefined) nodes.push([[bx, crownY, bz], 0])
  }
  return nodes
}

function foliageSquare(
  [x, y, z]: Pos,
  radius: number,
  dy: number,
  putLeaf: (pos: Pos) => void,
  skip: (dx: number, dz: number, radius: number, dy: number) => boolean,
) {
  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      if (!skip(Math.abs(dx), Math.abs(dz), radius, dy)) putLeaf([x + dx, y + dy, z + dz])
    }
  }
}

function foliage(rng: JavaRandom, node: Pos, fancy: boolean, putLeaf: (pos: Pos) => void) {
  const skip: Parameters<typeof foliageSquare>[4] = fancy
    ? (dx, dz, radius) => (dx + 0.5) ** 2 + (dz + 0.5) ** 2 > radius * radius
    : (dx, dz, radius, dy) => dx === radius && dz === radius && (rng.nextIntBelow(2, 1) || dy === 0)
  const top = fancy ? 4 : 0
  const bottom = fancy ? 0 : -3
  for (let dy = top; dy >= bottom; dy--) {
    const radius = fancy ? (dy === 4 || dy === 0 ? 2 : 3) : dy <= -2 ? 2 : 1
    foliageSquare(node, radius, dy, putLeaf, skip)
  }
}

function omitCorners(dx: number, dz: number, radius: number): boolean {
  return radius > 0 && dx === radius && dz === radius
}

function omitAcaciaTop(dx: number, dz: number): boolean {
  return (dx > 1 || dz > 1) && dx !== 0 && dz !== 0
}

function spruceFoliage(
  rng: JavaRandom,
  node: Pos,
  height: number,
  radius: number,
  putLeaf: (pos: Pos) => void,
) {
  const top = rng.nextInt(3)
  let rowRadius = rng.nextInt(2)
  let limit = 1
  let reset = 0
  for (let dy = top; dy >= -height; dy--) {
    foliageSquare(node, rowRadius, dy, putLeaf, omitCorners)
    if (rowRadius >= limit) {
      rowRadius = reset
      reset = 1
      limit = Math.min(limit + 1, radius)
    } else {
      rowRadius++
    }
  }
}

function updateFace(w: RuleWorld, inside: Pos, dir: Dir) {
  const outside = offset(inside, dir)
  const innerState = w.getState(inside)
  const outerState = w.getState(outside)
  const nextInner = w.directNeighborUpdate(inside, innerState, dir, outerState, outside)
  if (nextInner !== innerState) w.setBlockState(inside, nextInner, NOTIFY_LISTENERS)
  const nextOuter = w.directNeighborUpdate(outside, outerState, OPPOSITE[dir], nextInner, inside)
  if (nextOuter !== outerState) w.setBlockState(outside, nextOuter, NOTIFY_LISTENERS)
}

function finishTree(w: RuleWorld, trunk: JavaHashSet, leaves: JavaHashSet) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const set of [trunk, leaves]) {
    for (const pos of set) {
      for (const axis of [0, 1, 2] as const) {
        min[axis] = Math.min(min[axis], pos[axis])
        max[axis] = Math.max(max[axis], pos[axis])
      }
    }
  }
  const sizeX = max[0] - min[0] + 1
  const sizeY = max[1] - min[1] + 1
  const sizeZ = max[2] - min[2] + 1
  const occupied = new Uint8Array(sizeX * sizeY * sizeZ)
  const index = (x: number, y: number, z: number) =>
    ((x - min[0]) * sizeY + y - min[1]) * sizeZ + z - min[2]

  const frontier = Array.from({ length: 7 }, () => new JavaHashSet())
  for (const pos of trunk) frontier[0].add(pos)
  for (let distance = 0; distance < 7;) {
    const pos = frontier[distance].takeFirst()
    if (!pos) {
      distance++
      continue
    }
    if (distance > 0) {
      const state = w.states.with(w.getState(pos), "distance", String(distance))
      w.setBlockState(pos, state, TREE_FLAGS)
    }
    occupied[index(...pos)] = 1
    for (const dir of VALUES_ORDER) {
      const neighbor = offset(pos, dir)
      const [x, y, z] = neighbor
      if (x < min[0] || x > max[0] || y < min[1] || y > max[1] || z < min[2] || z > max[2]) {
        continue
      }
      if (occupied[index(x, y, z)]) continue
      const { type, props } = w.states.get(w.getState(neighbor))
      const current = blockTags.logs.has(type.id)
        ? 0
        : blockTags.leaves.has(type.id)
          ? Number(props.distance)
          : undefined
      if (current === undefined) continue
      const next = Math.min(current, distance + 1)
      if (next < 7) {
        frontier[next].add(neighbor)
        distance = Math.min(distance, next)
      }
    }
  }

  for (const [a, b, scan, negative, positive] of FACE_SCANS) {
    const pos: [number, number, number] = [0, 0, 0]
    for (pos[a] = min[a]; pos[a] <= max[a]; pos[a]++) {
      for (pos[b] = min[b]; pos[b] <= max[b]; pos[b]++) {
        let inRun = false
        for (pos[scan] = min[scan]; pos[scan] <= max[scan] + 1; pos[scan]++) {
          const inside = pos[scan] <= max[scan] && occupied[index(...pos)] === 1
          if (inRun !== inside) {
            if (inside) updateFace(w, [...pos], negative)
            else updateFace(w, offset(pos, negative), positive)
            inRun = inside
          }
        }
      }
    }
  }
}

export function generateTree(w: RuleWorld, pos: Pos, species: TreeSpecies): boolean {
  const [x, y, z] = pos
  if (species === "spruce" || species === "jungle") {
    const sapling = w.states.typeOf(w.getState(pos))
    const isSapling = (dx: number, dz: number) =>
      w.states.typeOf(w.getState([x + dx, y, z + dz])) === sapling
    for (let dx = 0; dx >= -1; dx--) {
      for (let dz = 0; dz >= -1; dz--) {
        if (
          isSapling(dx, dz) &&
          isSapling(dx + 1, dz) &&
          isSapling(dx, dz + 1) &&
          isSapling(dx + 1, dz + 1)
        ) {
          throw new SimError("E_UNSUPPORTED_MECHANISM", "large tree", { pos })
        }
      }
    }
  } else if (species === "oak" || species === "birch") {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const flower: Pos = [x + dx, y + dy, z + dz]
          if (blockTags.flowers.has(w.states.typeOf(w.getState(flower)).id)) {
            throw new SimError("E_UNSUPPORTED_MECHANISM", "bee-nest tree variant", { pos, flower })
          }
        }
      }
    }
  }

  const rng = w.sample("tree", pos)
  const fancy = species === "oak" && rng.nextIntBelow(10, 1)
  const sapling = w.getState(pos)
  w.setBlockState(pos, AIR, NO_REDRAW)
  const [baseHeight, firstBound, secondBound] = TRUNK_HEIGHTS[fancy ? "fancy" : species]
  const requested = baseHeight + rng.nextInt(firstBound) + rng.nextInt(secondBound)
  const spruceHeight = species === "spruce" ? Math.max(4, requested - 1 - rng.nextInt(2)) : 0
  const spruceRadius = species === "spruce" ? 2 + rng.nextInt(2) : 0
  const lowerLayers = species === "spruce" ? 2 : 1
  const upperRadius = fancy ? 0 : species === "spruce" || species === "acacia" ? 2 : 1
  const height =
    y >= WORLD_MIN_Y + 1 && y + requested + 1 <= WORLD_TOP_Y
      ? clearance(w, pos, requested, lowerLayers, upperRadius)
      : -1
  if (height < requested && !(fancy && height >= 4)) {
    w.setBlockState(pos, sapling, NO_REDRAW)
    return false
  }

  const trunk = new JavaHashSet()
  const leaves = new JavaHashSet()
  const below = offset(pos, "down")
  const soil = w.states.typeOf(w.getState(below)).id
  if (
    !blockTags.dirt.has(soil) ||
    soil === "minecraft:grass_block" ||
    soil === "minecraft:mycelium"
  ) {
    trunk.add(below)
    w.setBlockState(below, w.states.parse("minecraft:dirt"), TREE_FLAGS)
  }

  const log = w.states.parse(`minecraft:${species}_log[axis=y]`)
  const putLog = (at: Pos, axis: "x" | "y" | "z") => {
    if (!canReplace(w, at)) return false
    trunk.add(at)
    w.setBlockState(at, w.states.with(log, "axis", axis), TREE_FLAGS)
    return true
  }

  const leaf = w.states.parse(
    `minecraft:${species}_leaves[distance=7,persistent=false,waterlogged=false]`,
  )
  const putLeaf = (at: Pos) => {
    if (!canReplace(w, at)) return
    const { type, props } = w.states.get(w.getState(at))
    if (
      props.waterlogged === "true" ||
      (type.id === "minecraft:water" && props.level === "0") ||
      type.id === "minecraft:seagrass" ||
      type.id === "minecraft:tall_seagrass"
    ) {
      throw new SimError("E_UNSUPPORTED_MECHANISM", "tree would generate waterlogged leaves", {
        pos: at,
      })
    }
    leaves.add(at)
    w.setBlockState(at, leaf, TREE_FLAGS)
  }

  if (fancy) {
    for (const node of fancyTrunk(w, rng, pos, height, putLog)) foliage(rng, node, true, putLeaf)
  } else if (species === "acacia") {
    for (const [node, radius] of forkingTrunk(rng, pos, height, putLog)) {
      foliageSquare(node, 2 + radius, -1, putLeaf, omitCorners)
      foliageSquare(node, 1, 0, putLeaf, omitAcaciaTop)
      foliageSquare(node, 1 + radius, 0, putLeaf, omitAcaciaTop)
    }
  } else {
    for (let dy = 0; dy < height; dy++) putLog([x, y + dy, z], "y")
    const node = offset(pos, "up", height)
    if (species === "spruce") spruceFoliage(rng, node, spruceHeight, spruceRadius, putLeaf)
    else foliage(rng, node, false, putLeaf)
  }

  if (trunk.size === 0 && leaves.size === 0) {
    w.setBlockState(pos, sapling, NO_REDRAW)
    return false
  }
  finishTree(w, trunk, leaves)
  return true
}

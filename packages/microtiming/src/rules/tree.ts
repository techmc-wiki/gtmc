import { SimError } from "../errors"
import type { Dir, Pos } from "../wire"
import { offset, OPPOSITE, samePos } from "../world/geometry"
import { JavaHashSet } from "../world/java"
import { FORCE_STATE, NO_REDRAW, NOTIFY_ALL, NOTIFY_LISTENERS } from "../world/world"
import { blockTags } from "./materials"
import { VALUES_ORDER } from "./redstone"
import { AIR, type JavaRandom, type RuleWorld, WORLD_MIN_Y, WORLD_TOP_Y } from "./registry"

const TREE_FLAGS = NOTIFY_ALL | FORCE_STATE
const FACE_SCANS = [
  [0, 1, 2, "north", "south"],
  [2, 0, 1, "down", "up"],
  [1, 2, 0, "west", "east"],
] as const

function canReplace(w: RuleWorld, pos: Pos, allowLogs = false): boolean {
  const state = w.getState(pos)
  if (state === AIR) return true
  const id = w.states.typeOf(state).id
  return blockTags.replaceableByTrees.has(id) || (allowLogs && blockTags.logs.has(id))
}

function clearance(w: RuleWorld, [x, y, z]: Pos, height: number, fancy: boolean): number {
  for (let dy = 0; dy <= height + 1; dy++) {
    const radius = fancy || dy === 0 ? 0 : 1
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

function foliage(
  rng: JavaRandom,
  nodes: readonly Pos[],
  fancy: boolean,
  putLeaf: (pos: Pos) => void,
): void {
  for (const [x, y, z] of nodes) {
    const top = fancy ? 4 : 0
    const bottom = fancy ? 0 : -3
    for (let dy = top; dy >= bottom; dy--) {
      const radius = fancy ? (dy === 4 || dy === 0 ? 2 : 3) : dy <= -2 ? 2 : 1
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          if (fancy) {
            if ((Math.abs(dx) + 0.5) ** 2 + (Math.abs(dz) + 0.5) ** 2 > radius * radius) {
              continue
            }
          } else if (
            Math.abs(dx) === radius &&
            Math.abs(dz) === radius &&
            (rng.nextIntBelow(2, 1) || dy === 0)
          ) {
            continue
          }
          putLeaf([x + dx, y + dy, z + dz])
        }
      }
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

export function generateTree(w: RuleWorld, pos: Pos, species: "oak" | "birch"): boolean {
  const [x, y, z] = pos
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

  const rng = w.sample("tree", pos)
  const fancy = species === "oak" && rng.nextIntBelow(10, 1)
  const sapling = w.getState(pos)
  w.setBlockState(pos, AIR, NO_REDRAW)
  const requested =
    (fancy ? 3 : species === "oak" ? 4 : 5) + rng.nextInt(fancy ? 12 : 3) + rng.nextInt(1)
  const height =
    y >= WORLD_MIN_Y + 1 && y + requested + 1 <= WORLD_TOP_Y
      ? clearance(w, pos, requested, fancy)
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
    if (!canReplace(w, at)) return
    trunk.add(at)
    w.setBlockState(at, w.states.with(log, "axis", axis), TREE_FLAGS)
  }
  let nodes: readonly Pos[]
  if (fancy) {
    nodes = fancyTrunk(w, rng, pos, height, putLog)
  } else {
    for (let dy = 0; dy < height; dy++) putLog([x, y + dy, z], "y")
    nodes = [offset(pos, "up", height)]
  }

  const leaf = w.states.parse(
    `minecraft:${species}_leaves[distance=7,persistent=false,waterlogged=false]`,
  )
  foliage(rng, nodes, fancy, (at) => {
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
  })

  if (trunk.size === 0 && leaves.size === 0) {
    w.setBlockState(pos, sapling, NO_REDRAW)
    return false
  }
  finishTree(w, trunk, leaves)
  return true
}

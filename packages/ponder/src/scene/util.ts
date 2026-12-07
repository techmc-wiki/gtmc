import {
  AABB,
  BlockPos,
  DIRECTION_NORMAL,
  Vec3,
  type BlockPosLike,
  type Direction,
  type Vec3Like,
  toBlockPos,
} from "../math"
import { type BlockRegistry, type PonderBlockState, parseBlockState } from "../world/block-state"
import { Selection } from "../world/selection"

const NO_BLOCKS: BlockRegistry = {
  getBlock: () => null,
}

/**
 * Helpers handed to scene programs for building selections and coordinates.
 *
 * Scene files cannot import classes (they are compiled as standalone modules),
 * so every constructor they need is exposed here, including `block` and
 * `aabb`.
 */
export class SceneBuildingUtil {
  readonly size: BlockPos

  private readonly registry: BlockRegistry | undefined

  constructor(size: BlockPosLike, registry?: BlockRegistry) {
    this.size = toBlockPos(size)
    this.registry = registry
  }

  select(): SelectionBuilder {
    return new SelectionBuilder(this.size)
  }

  vector(): VectorBuilder {
    return new VectorBuilder()
  }

  grid(): GridBuilder {
    return new GridBuilder()
  }

  block(state: string): PonderBlockState {
    if (this.registry !== undefined) return parseBlockState(state, this.registry)
    return parseBlockState(state, NO_BLOCKS, { allowUnknown: true })
  }

  aabb(a: Vec3Like, b: Vec3Like): AABB {
    return new AABB(a, b)
  }
}

export class SelectionBuilder {
  private readonly size: BlockPos

  constructor(size: BlockPos) {
    this.size = size
  }

  everywhere(): Selection {
    if (this.size.x <= 0 || this.size.y <= 0 || this.size.z <= 0) return new Selection()
    return this.fromTo(0, 0, 0, this.size.x - 1, this.size.y - 1, this.size.z - 1)
  }

  position(position: BlockPosLike): Selection
  position(x: number, y: number, z: number): Selection
  position(a: BlockPosLike | number, b?: number, c?: number): Selection {
    const position = typeof a === "number" ? new BlockPos(a, b ?? 0, c ?? 0) : toBlockPos(a)
    return new Selection([position])
  }

  fromTo(from: BlockPosLike, to: BlockPosLike): Selection
  fromTo(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): Selection
  fromTo(
    a: BlockPosLike | number,
    b: BlockPosLike | number,
    c?: number,
    d?: number,
    e?: number,
    f?: number,
  ): Selection {
    let from: BlockPos
    let to: BlockPos
    if (typeof a === "number") {
      from = new BlockPos(a, b as number, c ?? 0)
      to = new BlockPos(d ?? 0, e ?? 0, f ?? 0)
    } else {
      from = toBlockPos(a)
      to = toBlockPos(b as BlockPosLike)
    }

    const minX = Math.min(from.x, to.x)
    const minY = Math.min(from.y, to.y)
    const minZ = Math.min(from.z, to.z)
    const maxX = Math.max(from.x, to.x)
    const maxY = Math.max(from.y, to.y)
    const maxZ = Math.max(from.z, to.z)

    const positions: BlockPos[] = []
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          positions.push(new BlockPos(x, y, z))
        }
      }
    }
    return new Selection(positions)
  }

  column(x: number, z: number): Selection {
    if (this.size.y <= 0) return new Selection()
    return this.fromTo(x, 0, z, x, this.size.y - 1, z)
  }

  layer(y: number): Selection {
    if (this.size.x <= 0 || this.size.z <= 0) return new Selection()
    return this.fromTo(0, y, 0, this.size.x - 1, y, this.size.z - 1)
  }

  layersFrom(y: number): Selection {
    if (this.size.x <= 0 || this.size.z <= 0 || y > this.size.y - 1) {
      return new Selection()
    }
    return this.fromTo(0, y, 0, this.size.x - 1, this.size.y - 1, this.size.z - 1)
  }

  layers(y: number, height: number): Selection {
    if (height <= 0 || this.size.x <= 0 || this.size.z <= 0) return new Selection()
    return this.fromTo(0, y, 0, this.size.x - 1, y + height - 1, this.size.z - 1)
  }

  cuboid(origin: BlockPosLike, size: BlockPosLike): Selection {
    const start = toBlockPos(origin)
    const extent = toBlockPos(size)
    return this.fromTo(start, start.offset(extent.x, extent.y, extent.z))
  }
}

export class VectorBuilder {
  centerOf(position: BlockPosLike): Vec3
  centerOf(x: number, y: number, z: number): Vec3
  centerOf(a: BlockPosLike | number, b?: number, c?: number): Vec3 {
    const position = typeof a === "number" ? new BlockPos(a, b ?? 0, c ?? 0) : toBlockPos(a)
    return new Vec3(position.x + 0.5, position.y + 0.5, position.z + 0.5)
  }

  topOf(position: BlockPosLike): Vec3
  topOf(x: number, y: number, z: number): Vec3
  topOf(a: BlockPosLike | number, b?: number, c?: number): Vec3 {
    const position = typeof a === "number" ? new BlockPos(a, b ?? 0, c ?? 0) : toBlockPos(a)
    return new Vec3(position.x + 0.5, position.y + 1, position.z + 0.5)
  }

  blockSurface(position: BlockPosLike, direction: Direction, margin = 0): Vec3 {
    const normal = DIRECTION_NORMAL[direction]
    const distance = 0.5 + margin
    return this.centerOf(position).add(
      normal[0] * distance,
      normal[1] * distance,
      normal[2] * distance,
    )
  }

  of(x: number, y: number, z: number): Vec3 {
    return new Vec3(x, y, z)
  }
}

export class GridBuilder {
  at(x: number, y: number, z: number): BlockPos {
    return new BlockPos(x, y, z)
  }

  zero(): BlockPos {
    return new BlockPos(0, 0, 0)
  }
}

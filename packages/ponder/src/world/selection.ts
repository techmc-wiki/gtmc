import { type BlockPos, AABB, Vec3, type BlockPosLike, toBlockPos } from "../math"

/**
 * Immutable set of block positions.
 *
 * `add` and `substract` return new selections like Ponder's builder helpers, so
 * instructions can keep a stable copy of a region while derived regions are
 * being assembled.
 */
export class Selection implements Iterable<BlockPos> {
  private readonly positions: Map<string, BlockPos>

  constructor(positions: Iterable<BlockPosLike> = []) {
    this.positions = new Map()
    for (const position of positions) this.addPosition(position)
  }

  add(other: Selection): Selection {
    const result = this.copy()
    for (const position of other.positions.values()) result.addPosition(position)
    return result
  }

  substract(other: Selection): Selection {
    const result = new Selection()
    for (const [key, position] of this.positions) {
      if (!other.positions.has(key)) result.positions.set(key, position)
    }
    return result
  }

  copy(): Selection {
    return new Selection(this.positions.values())
  }

  test(position: BlockPosLike): boolean {
    return this.positions.has(toBlockPos(position).key())
  }

  isEmpty(): boolean {
    return this.positions.size === 0
  }

  get size(): number {
    return this.positions.size
  }

  bounds(): AABB {
    if (this.positions.size === 0) return new AABB([0, 0, 0], [0, 0, 0])

    let minX = Infinity
    let minY = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let maxZ = -Infinity

    for (const position of this.positions.values()) {
      minX = Math.min(minX, position.x)
      minY = Math.min(minY, position.y)
      minZ = Math.min(minZ, position.z)
      maxX = Math.max(maxX, position.x)
      maxY = Math.max(maxY, position.y)
      maxZ = Math.max(maxZ, position.z)
    }

    return new AABB([minX, minY, minZ], [maxX, maxY, maxZ])
  }

  getCenter(): Vec3 {
    const { min, max } = this.bounds()
    return new Vec3((min.x + max.x + 1) / 2, (min.y + max.y + 1) / 2, (min.z + max.z + 1) / 2)
  }

  [Symbol.iterator](): IterableIterator<BlockPos> {
    return this.positions.values()
  }

  private addPosition(position: BlockPosLike): void {
    const blockPos = toBlockPos(position)
    const key = blockPos.key()
    if (!this.positions.has(key)) this.positions.set(key, blockPos)
  }
}

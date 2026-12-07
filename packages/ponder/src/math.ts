export type Direction = "down" | "up" | "north" | "south" | "west" | "east"

export const DIRECTION_NORMAL: Record<Direction, [number, number, number]> = {
  down: [0, -1, 0],
  up: [0, 1, 0],
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  east: [1, 0, 0],
}

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  down: "up",
  up: "down",
  north: "south",
  south: "north",
  west: "east",
  east: "west",
}

export function oppositeDirection(direction: Direction): Direction {
  return OPPOSITE_DIRECTION[direction]
}

export type Pointing = "up" | "down" | "left" | "right"

export type Vec3Like = Vec3 | BlockPos | readonly [number, number, number]
export type BlockPosLike = BlockPos | readonly [number, number, number]

/** Immutable floating-point vector. */
export class Vec3 {
  static readonly ZERO = new Vec3(0, 0, 0)

  readonly x: number
  readonly y: number
  readonly z: number

  constructor(x = 0, y = 0, z = 0) {
    this.x = x
    this.y = y
    this.z = z
  }

  add(value: Vec3Like | number, y?: number, z?: number): Vec3 {
    const [dx, dy, dz] = resolveComponents(value, y, z)
    return new Vec3(this.x + dx, this.y + dy, this.z + dz)
  }

  subtract(value: Vec3Like | number, y?: number, z?: number): Vec3 {
    const [dx, dy, dz] = resolveComponents(value, y, z)
    return new Vec3(this.x - dx, this.y - dy, this.z - dz)
  }

  scale(factor: number): Vec3 {
    return new Vec3(this.x * factor, this.y * factor, this.z * factor)
  }

  lerp(value: Vec3Like, t: number): Vec3 {
    const target = toVec3(value)
    return new Vec3(
      this.x + (target.x - this.x) * t,
      this.y + (target.y - this.y) * t,
      this.z + (target.z - this.z) * t,
    )
  }

  equals(value: Vec3Like): boolean {
    const other = toVec3(value)
    return this.x === other.x && this.y === other.y && this.z === other.z
  }

  toArray(): [number, number, number] {
    return [this.x, this.y, this.z]
  }
}

/** Immutable integer block position. */
export class BlockPos {
  static readonly ZERO = new BlockPos(0, 0, 0)

  readonly x: number
  readonly y: number
  readonly z: number

  constructor(x = 0, y = 0, z = 0) {
    this.x = Math.floor(x)
    this.y = Math.floor(y)
    this.z = Math.floor(z)
  }

  offset(dx: number, dy: number, dz: number): BlockPos {
    return new BlockPos(this.x + dx, this.y + dy, this.z + dz)
  }

  relative(direction: Direction, distance = 1): BlockPos {
    const normal = DIRECTION_NORMAL[direction]
    return new BlockPos(
      this.x + normal[0] * distance,
      this.y + normal[1] * distance,
      this.z + normal[2] * distance,
    )
  }

  above(distance = 1): BlockPos {
    return this.relative("up", distance)
  }

  below(distance = 1): BlockPos {
    return this.relative("down", distance)
  }

  north(distance = 1): BlockPos {
    return this.relative("north", distance)
  }

  south(distance = 1): BlockPos {
    return this.relative("south", distance)
  }

  west(distance = 1): BlockPos {
    return this.relative("west", distance)
  }

  east(distance = 1): BlockPos {
    return this.relative("east", distance)
  }

  equals(value: BlockPosLike): boolean {
    const other = toBlockPos(value)
    return this.x === other.x && this.y === other.y && this.z === other.z
  }

  key(): string {
    return `${this.x},${this.y},${this.z}`
  }
}

/** Axis-aligned bounding box with sorted corners. */
export class AABB {
  readonly min: Vec3
  readonly max: Vec3

  constructor(a: Vec3Like, b: Vec3Like) {
    const first = toVec3(a)
    const second = toVec3(b)
    this.min = new Vec3(
      Math.min(first.x, second.x),
      Math.min(first.y, second.y),
      Math.min(first.z, second.z),
    )
    this.max = new Vec3(
      Math.max(first.x, second.x),
      Math.max(first.y, second.y),
      Math.max(first.z, second.z),
    )
  }

  inflate(x: number, y = x, z = x): AABB {
    return new AABB(
      [this.min.x - x, this.min.y - y, this.min.z - z],
      [this.max.x + x, this.max.y + y, this.max.z + z],
    )
  }

  expandTowards(x: number, y: number, z: number): AABB {
    let minX = this.min.x
    let minY = this.min.y
    let minZ = this.min.z
    let maxX = this.max.x
    let maxY = this.max.y
    let maxZ = this.max.z

    if (x < 0) minX += x
    else if (x > 0) maxX += x
    if (y < 0) minY += y
    else if (y > 0) maxY += y
    if (z < 0) minZ += z
    else if (z > 0) maxZ += z

    return new AABB([minX, minY, minZ], [maxX, maxY, maxZ])
  }

  move(x: number, y: number, z: number): AABB {
    return new AABB(
      [this.min.x + x, this.min.y + y, this.min.z + z],
      [this.max.x + x, this.max.y + y, this.max.z + z],
    )
  }

  getCenter(): Vec3 {
    return new Vec3(
      (this.min.x + this.max.x) / 2,
      (this.min.y + this.max.y) / 2,
      (this.min.z + this.max.z) / 2,
    )
  }
}

export function toVec3(value: Vec3Like): Vec3 {
  if (value instanceof Vec3) return value
  if (value instanceof BlockPos) return new Vec3(value.x, value.y, value.z)
  return new Vec3(value[0], value[1], value[2])
}

export function toBlockPos(value: BlockPosLike): BlockPos {
  if (value instanceof BlockPos) return value
  return new BlockPos(value[0], value[1], value[2])
}

function resolveComponents(
  value: Vec3Like | number,
  y?: number,
  z?: number,
): [number, number, number] {
  if (typeof value === "number") return [value, y ?? 0, z ?? 0]
  const vector = toVec3(value)
  return [vector.x, vector.y, vector.z]
}

export const PONDER_PALETTE = {
  white: 0xeeeeee,
  black: 0x221111,
  red: 0xff5d6c,
  green: 0x8cba51,
  blue: 0x5f6caf,
  slow: 0x22ff22,
  medium: 0x0084ff,
  fast: 0xff55ff,
  input: 0x7fcde0,
  output: 0xddc166,
} as const

export type PonderPalette = keyof typeof PONDER_PALETTE

/**
 * Ponder draws palette text lighter than the outline it belongs to by mixing
 * the palette color halfway with a warm off-white.
 */
export function paletteTextColor(palette: PonderPalette): string {
  return mixHex(PONDER_PALETTE[palette], 0xffffdd, 0.5)
}

function mixHex(from: number, to: number, t: number): string {
  const r = Math.round(((from >> 16) & 0xff) + (((to >> 16) & 0xff) - ((from >> 16) & 0xff)) * t)
  const g = Math.round(((from >> 8) & 0xff) + (((to >> 8) & 0xff) - ((from >> 8) & 0xff)) * t)
  const b = Math.round((from & 0xff) + ((to & 0xff) - (from & 0xff)) * t)
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function toHex(channel: number): string {
  return channel.toString(16).padStart(2, "0")
}

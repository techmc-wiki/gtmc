import { Gunzip, ZipPassThrough } from "fflate"

import { SimError } from "../errors"
import type { Pos } from "../wire"
import { isLongArray, type NbtCompound, nbtNumber, type NbtValue, readNbt } from "./nbt"
import { convertToBaseline } from "./versions"

export const LIMITS = {
  sidecarBytes: 128 * 1024,
  blueprintBytes: 4 * 1024 * 1024,
  nbtBytes: 32 * 1024 * 1024,
  regions: 16,
  regionVolume: 262_144,
  totalVolume: 1_048_576,
} as const

const LITEMATIC_VERSIONS = new Set([5, 6, 7])
const GZIP_HEADER = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0])
const EMPTY = new Uint8Array(0)

export interface PaletteEntry {
  name: string
  properties: Record<string, string>
  /** Why 1.20.1 cannot represent this state; `name` and `properties` are then as saved. */
  unsupported?: string
}

/** One region normalized to blueprint coordinates `S`; `paletteIndex` walks Litematica's y/z/x order. */
export interface BlueprintRegion {
  name: string
  min: Pos
  /** The first corner, which anchors entity NBT `Pos` even on a negative size axis. */
  position: Pos
  size: Pos
  palette: PaletteEntry[]
  paletteIndex(x: number, y: number, z: number): number
  tileEntities: { pos: Pos; nbt: NbtCompound; nbtPath: string }[]
  entities: { nbt: NbtCompound; nbtPath: string }[]
}

export interface Blueprint {
  regions: BlueprintRegion[]
}

function fmt(message: string, nbtPath?: string): never {
  throw new SimError("E_IMPORT_FORMAT", message, nbtPath ? { nbtPath } : {})
}

/** A negative size extends from `p` toward smaller coordinates, endpoints included. */
const extend = (p: number, s: number) => (s < 0 ? p + s + 1 : p)

function get(c: NbtCompound, key: string, path: string): NbtValue {
  return c.get(key) ?? fmt(`missing ${key}`, `${path}.${key}`)
}
function compound(c: NbtCompound, key: string, path: string): NbtCompound {
  const v = get(c, key, path)
  return v instanceof Map ? v : fmt(`${key} is not a compound`, `${path}.${key}`)
}
function intField(c: NbtCompound, key: string, path: string): number {
  const v = nbtNumber(c.get(key))
  return v !== undefined && Number.isInteger(v)
    ? v
    : fmt(`${key} is not an integer`, `${path}.${key}`)
}
function list(c: NbtCompound, key: string, path: string): NbtValue[] {
  const v = c.get(key)
  if (v === undefined) return []
  return Array.isArray(v) ? v : fmt(`${key} is not a list`, `${path}.${key}`)
}
function vec(c: NbtCompound, key: string, path: string): Pos {
  const v = compound(c, key, path)
  const p = `${path}.${key}`
  return [intField(v, "x", p), intField(v, "y", p), intField(v, "z", p)]
}

function bitLength(n: number) {
  return n === 0 ? 0 : 32 - Math.clz32(n)
}

/** Reads `bits` bits at bit offset `start` of a little-endian bit stream packed in Java longs. */
function readBits(words: Int32Array, start: number, bits: number): number {
  let value = 0
  for (let j = 0; j < bits; j++) {
    const q = start + j
    const longIndex = Math.floor(q / 64)
    const bit = q % 64
    const word = words[longIndex * 2 + (bit < 32 ? 1 : 0)]!
    value |= ((word >>> (bit & 31)) & 1) << j
  }
  return value >>> 0
}

export function decodeLitematic(bytes: Uint8Array): Blueprint {
  let raw: Uint8Array = bytes
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (bytes.length > LIMITS.blueprintBytes) {
      throw new SimError("E_IMPORT_INPUT_LIMIT", "blueprint file too large", {
        completed: bytes.length,
        limit: LIMITS.blueprintBytes,
      })
    }
    const chunks: Uint8Array[] = []
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // ZipPassThrough exposes fflate's streaming CRC32 without recompressing the data.
    const newMember = () => {
      const member = new ZipPassThrough("")
      member.ondata = (_error, chunk) => {
        if (chunk.length) chunks.push(chunk)
      }
      return member
    }
    let member = newMember()
    let memberStart = 0
    let length = 0
    const stream = new Gunzip((chunk) => {
      length += chunk.length
      if (length > LIMITS.nbtBytes) {
        throw new SimError("E_IMPORT_INPUT_LIMIT", "decompressed NBT too large", {
          limit: LIMITS.nbtBytes,
        })
      }
      if (chunk.length) member.push(chunk)
    })
    stream.onmember = (offset) => {
      member.push(EMPTY, true)
      if (
        view.getUint32(offset - 8, true) !== member.crc >>> 0 ||
        view.getUint32(offset - 4, true) !== member.size >>> 0
      ) {
        fmt("invalid gzip trailer")
      }
      memberStart = offset
      if (offset < bytes.length) member = newMember()
    }
    try {
      // Bound each push so a small compressed file cannot inflate all at once.
      const chunkSize = 4096
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const end = Math.min(offset + chunkSize, bytes.length)
        stream.push(bytes.subarray(offset, end))
      }
      // Gunzip reports the preceding trailer's end only when it sees the next header.
      stream.push(GZIP_HEADER)
      if (memberStart !== bytes.length) fmt("truncated gzip data")
    } catch (error) {
      if (error instanceof SimError) throw error
      throw new SimError("E_IMPORT_FORMAT", "blueprint is not gzip data")
    }
    raw = chunks.length === 1 ? chunks[0]! : new Uint8Array(length)
    if (chunks.length > 1) {
      let offset = 0
      for (const chunk of chunks) {
        raw.set(chunk, offset)
        offset += chunk.length
      }
    }
  } else if (bytes.length > LIMITS.nbtBytes) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "decompressed NBT too large", {
      limit: LIMITS.nbtBytes,
    })
  }
  const root = readNbt(raw)
  const version = intField(root, "Version", "")
  if (!LITEMATIC_VERSIONS.has(version)) {
    fmt(`unsupported litematic version ${version}`, ".Version")
  }
  const dataVersion = intField(root, "MinecraftDataVersion", "")
  const regionsTag = compound(root, "Regions", "")
  if (regionsTag.size > LIMITS.regions) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "too many regions", {
      completed: regionsTag.size,
      limit: LIMITS.regions,
    })
  }
  let total = 0
  const regions: BlueprintRegion[] = []
  for (const [name, value] of regionsTag) {
    const path = `.Regions.${name}`
    if (!(value instanceof Map)) fmt("region is not a compound", path)
    const region = readRegion(name, value, path)
    total += region.size[0] * region.size[1] * region.size[2]
    if (total > LIMITS.totalVolume) {
      throw new SimError("E_IMPORT_INPUT_LIMIT", "regions too large in total", {
        completed: total,
        limit: LIMITS.totalVolume,
      })
    }
    for (const other of regions) {
      const overlaps = [0, 1, 2].every(
        (a) =>
          region.min[a]! < other.min[a]! + other.size[a]! &&
          other.min[a]! < region.min[a]! + region.size[a]!,
      )
      if (overlaps) fmt(`regions ${other.name} and ${name} overlap`, path)
    }
    regions.push(region)
  }
  const blueprint: Blueprint = { regions }
  convertToBaseline(blueprint, dataVersion)
  return blueprint
}

function readRegion(name: string, tag: NbtCompound, path: string): BlueprintRegion {
  const position = vec(tag, "Position", path)
  const signed = vec(tag, "Size", path)
  if (signed.some((s) => s === 0)) fmt("region size has a zero axis", `${path}.Size`)
  const size: Pos = [Math.abs(signed[0]), Math.abs(signed[1]), Math.abs(signed[2])]
  const min: Pos = [
    extend(position[0], signed[0]),
    extend(position[1], signed[1]),
    extend(position[2], signed[2]),
  ]
  const volume = size[0] * size[1] * size[2]
  if (volume > LIMITS.regionVolume) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "region too large", {
      nbtPath: path,
      completed: volume,
      limit: LIMITS.regionVolume,
    })
  }

  const palette = list(tag, "BlockStatePalette", path).map((entry, i): PaletteEntry => {
    const p = `${path}.BlockStatePalette[${i}]`
    if (!(entry instanceof Map)) return fmt("palette entry is not a compound", p)
    const nameTag = entry.get("Name")
    if (typeof nameTag !== "string") return fmt("palette entry without Name", p)
    const properties: Record<string, string> = {}
    const props = entry.get("Properties")
    if (props !== undefined) {
      if (!(props instanceof Map)) return fmt("Properties is not a compound", p)
      for (const [k, v] of props) {
        if (typeof v !== "string") return fmt(`property ${k} is not a string`, `${p}.Properties`)
        properties[k] = v
      }
    }
    return { name: nameTag, properties }
  })
  if (palette.length === 0) fmt("empty palette", `${path}.BlockStatePalette`)

  const statesTag = get(tag, "BlockStates", path)
  if (!isLongArray(statesTag)) fmt("BlockStates is not a long array", `${path}.BlockStates`)
  const words = statesTag.words
  const bits = Math.max(2, bitLength(palette.length - 1))
  if (words.length / 2 < Math.ceil((volume * bits) / 64)) {
    fmt("BlockStates too short", `${path}.BlockStates`)
  }
  const [sx, , sz] = size
  const paletteIndex = (x: number, y: number, z: number) => {
    const index = readBits(words, (y * sx * sz + z * sx + x) * bits, bits)
    if (index >= palette.length) fmt(`palette index ${index} out of range`, `${path}.BlockStates`)
    return index
  }

  const tileEntities = list(tag, "TileEntities", path).map((te, i) => {
    const p = `${path}.TileEntities[${i}]`
    if (!(te instanceof Map)) return fmt("tile entity is not a compound", p)
    const pos: Pos = [
      intField(te, "x", p) + min[0],
      intField(te, "y", p) + min[1],
      intField(te, "z", p) + min[2],
    ]
    return { pos, nbt: te, nbtPath: p }
  })
  const entities = list(tag, "Entities", path).map((nbt, i) => {
    const nbtPath = `${path}.Entities[${i}]`
    if (!(nbt instanceof Map)) return fmt("entity is not a compound", nbtPath)
    return { nbt, nbtPath }
  })
  // Pending block and fluid ticks are dropped: the world starts with empty tick queues.
  return { name, min, position, size, palette, paletteIndex, tileEntities, entities }
}

import { SimError } from "../errors"
import { canonicalJson } from "../wire"

/** A Java `long` kept as two signed 32-bit halves; nothing here needs its numeric value. */
export type NbtLong = { readonly hi: number; readonly lo: number }
/** `TAG_Long_Array` as interleaved `[hi0, lo0, hi1, lo1, ...]` words. */
export type NbtLongArray = { readonly words: Int32Array }

export function isLongArray(v: unknown): v is NbtLongArray {
  return typeof v === "object" && v !== null && "words" in v && v.words instanceof Int32Array
}
type NbtNumber = { readonly type: 1 | 2 | 3 | 5 | 6; readonly value: number }
export type NbtCompound = Map<string, NbtValue>
export type NbtValue =
  | NbtNumber
  | string
  | NbtLong
  | NbtLongArray
  | Int8Array
  | Int32Array
  | NbtValue[]
  | NbtCompound

const MAX_DEPTH = 512

export function nbtNumber(tag: NbtValue | undefined): number | undefined {
  return typeof tag === "object" && "value" in tag ? tag.value : undefined
}

/** Compounds compare by key; lists stay ordered, and numeric and array tag types stay distinct. */
export function canonicalItemTag(tag: NbtCompound): string {
  let hasNaN = false
  const encode = (value: NbtValue): unknown => {
    if (typeof value === "string") return value
    if (value instanceof Map) {
      return Object.fromEntries(Array.from(value, ([key, child]) => [key, encode(child)]))
    }
    if (Array.isArray(value)) return value.map(encode)
    if (value instanceof Int8Array) return [7, ...value]
    if (value instanceof Int32Array) return [11, ...value]
    if ("words" in value) return [12, ...value.words]
    if ("hi" in value) return [4, value.hi, value.lo]
    if (Number.isNaN(value.value)) hasNaN = true
    return [value.type, String(value.value)]
  }
  const compound = encode(tag)
  // A top-level array marks NaN tags, preserving their contents and deterministic checkpoint bytes.
  return canonicalJson(hasNaN ? [compound] : compound).slice(0, -1)
}

/** Parses an uncompressed, big-endian NBT document with a named root compound. */
export function readNbt(bytes: Uint8Array): NbtCompound {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0

  const need = (n: number, path: string) => {
    if (n < 0 || at + n > bytes.length) {
      throw new SimError("E_IMPORT_FORMAT", "truncated NBT", { nbtPath: path })
    }
  }
  const u8 = (p: string) => (need(1, p), view.getUint8(at++))
  const i16 = (p: string) => (need(2, p), (at += 2), view.getInt16(at - 2))
  const u16 = (p: string) => (need(2, p), (at += 2), view.getUint16(at - 2))
  const i32 = (p: string) => (need(4, p), (at += 4), view.getInt32(at - 4))
  const string = (p: string) => {
    const length = u16(p)
    need(length, p)
    const end = at + length
    let result = ""
    // DataInput.readUTF: supplementary characters are encoded as two UTF-16 surrogates.
    while (at < end) {
      const lead = bytes[at++]!
      if (lead < 0x80) {
        result += String.fromCharCode(lead)
        continue
      }
      const width = lead < 0xe0 ? 2 : 3
      if (lead < 0xc0 || lead >= 0xf0 || at + width - 1 > end) {
        throw new SimError("E_IMPORT_FORMAT", "invalid modified UTF-8 in NBT", { nbtPath: p })
      }
      let code = lead & (0x7f >> width)
      for (let i = 1; i < width; i++) {
        const next = bytes[at++]!
        if ((next & 0xc0) !== 0x80) {
          throw new SimError("E_IMPORT_FORMAT", "invalid modified UTF-8 in NBT", { nbtPath: p })
        }
        code = (code << 6) | (next & 0x3f)
      }
      result += String.fromCharCode(code)
    }
    return result
  }
  const length = (p: string, width: number) => {
    const n = i32(p)
    need(n * width, p)
    return n
  }

  const payload = (type: number, path: string, depth: number): NbtValue => {
    if (depth > MAX_DEPTH) {
      throw new SimError("E_IMPORT_FORMAT", "NBT nested too deeply", { nbtPath: path })
    }
    switch (type) {
      case 1:
        need(1, path)
        return { type, value: view.getInt8(at++) }
      case 2:
        return { type, value: i16(path) }
      case 3:
        return { type, value: i32(path) }
      case 4:
        return { hi: i32(path), lo: i32(path) }
      case 5: {
        need(4, path)
        const value = view.getFloat32(at)
        at += 4
        return { type, value }
      }
      case 6: {
        need(8, path)
        const value = view.getFloat64(at)
        at += 8
        return { type, value }
      }
      case 7: {
        const n = length(path, 1)
        at += n
        return new Int8Array(bytes.slice(at - n, at).buffer)
      }
      case 8:
        return string(path)
      case 9: {
        const itemType = u8(path)
        const n = length(path, 0)
        if (n > 0 && itemType === 0) {
          throw new SimError("E_IMPORT_FORMAT", "list of TAG_End", { nbtPath: path })
        }
        // Every non-empty payload takes at least one byte, so this bounds the allocation.
        need(n, path)
        const list: NbtValue[] = []
        for (let i = 0; i < n; i++) list.push(payload(itemType, `${path}[${i}]`, depth + 1))
        return list
      }
      case 10: {
        const compound: NbtCompound = new Map()
        for (;;) {
          const tag = u8(path)
          if (tag === 0) return compound
          const name = string(path)
          compound.set(name, payload(tag, `${path}.${name}`, depth + 1))
        }
      }
      case 11:
      case 12: {
        const longs = type === 12
        const n = length(path, longs ? 8 : 4)
        const words = new Int32Array(longs ? n * 2 : n)
        for (let i = 0; i < words.length; i++) words[i] = i32(path)
        return longs ? { words } : words
      }
      default:
        throw new SimError("E_IMPORT_FORMAT", `unknown NBT tag ${type}`, { nbtPath: path })
    }
  }

  if (u8("") !== 10) throw new SimError("E_IMPORT_FORMAT", "NBT root is not a compound")
  string("")
  const root = payload(10, "", 0) as NbtCompound
  if (at !== bytes.length) throw new SimError("E_IMPORT_FORMAT", "trailing bytes after NBT root")
  return root
}
